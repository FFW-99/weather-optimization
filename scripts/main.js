// ============================================================
//  Weather Optimization  v3.2
//  Погода рисуется по тем же формулам, что в ванили (Weather.java):
//  дождь, брызги, снег и бури с покачиванием, вращением и ветром.
//  Оптимизация: считаем только то, что попадает в экран, и привязываем
//  частицы к миру плитками (зум их не ускоряет). Родной рендер глушится.
//  Брызги идут тем же путём, что в ванили: Draw.draw(Layer.debris, ...).
//  Сверено с исходниками Mindustry: Weather.java, RainWeather.java.
// ============================================================
var VERSION = "3.2";

// ---- Настройки ----
var SPLASH = true;        // брызги от капель
var SPLASH_LOOKUPS = 300; // максимум проверок пола под брызгами за кадр
var MAX_ITER = 8000;      // предел проверок частиц за кадр (срабатывает только при очень сильном отдалении)
var SHOW_STATUS = true;   // одна диагностическая всплывашка через 8 с после входа в мир (потом поставь false)

var TILE = 512;           // размер плитки мира в юнитах
var TABLE = 400;          // размер таблицы случайных чисел
var OFF = 1e9;            // "плотность", при которой родной рендер рисует 0 частиц

// ---- Таблицы случайных чисел (создаются один раз) ----
var sx = [], sy = [], k1 = [], k2 = [], sz = [], al = [], lx = [], ly = [];
var px = [], py = [], ph = [], sxl = [], syl = [], lf = [];
for (var q = 0; q < TABLE; q++) {
    sx.push(Math.random() * TILE);
    sy.push(Math.random() * TILE);
    k1.push(0.5 + Math.random() * 0.5);   // scl в ванили: rand(0.5, 1)
    k2.push(0.5 + Math.random() * 0.5);   // scl2 в ванили: rand(0.5, 1)
    sz.push(Math.random());
    al.push(Math.random());
    lx.push(0);
    ly.push(0);
    px.push(Math.random() * TILE);
    py.push(Math.random() * TILE);
    ph.push(Math.random());
    sxl.push(0);
    syl.push(0);
    lf.push(0);
}

var items = [];
var failed = false;
var splashFailed = false;
var splashErr = "";

// ---- Диагностика ----
var rainDrawn = 0;        // сколько капель нарисовано в последнем кадре
var lastG = 0;            // сколько брызг на земле нарисовано в последнем кадре
var lastW = 0;            // сколько всплесков на воде нарисовано в последнем кадре
var diagStart = 0;
var diagNext = 0;
var diagCount = 0;
var dbgQueued = 0;        // сколько раз брызги поставлены в очередь
var dbgCalls = 0;         // сколько раз игра реально вызвала отрисовку брызг
var dbgCand = 0;          // сколько меток дошло до проверки пола в последнем кадре
var dbgNull = 0;          // из них без клетки под ними
var dbgOth = 0;           // из них на полу, где брызги не рисуются
var dbgName = "";         // что это за пол

function mod(v, m) {
    return ((v % m) + m) % m;
}

function shortErr(e) {
    var t = String(e);
    try {
        if (e.lineNumber !== undefined) t += " (line " + e.lineNumber + ")";
    } catch (x) {}
    return t.substring(0, 220);
}

function toast(text, sec) {
    try {
        Vars.ui.showInfoToast(text, sec);
    } catch (x) {}
}

// Ошибка отрисовки: останавливаем нашу погоду и показываем текст ошибки.
// Родную погоду не возвращаем: на телефоне она даёт около 4 FPS.
function fail(where, e) {
    failed = true;
    var msg = where + ": " + shortErr(e);
    Log.err("[weather-optimizer] v" + VERSION + " " + msg);
    toast("Weather mod v" + VERSION + " error, weather off: " + msg, 8);
}

// Мелкая ошибка в одной метке брызг: запоминаем текст, но брызги не отключаем
var softCount = 0;
function softErr(e) {
    softCount++;
    if (softCount == 1) {
        splashErr = shortErr(e);
        Log.err("[weather-optimizer] v" + VERSION + " splash (soft): " + splashErr);
    }
}

// Ошибка только в брызгах: дождь продолжает работать, но ошибку видно сразу
function splashFail(e) {
    splashFailed = true;
    splashErr = shortErr(e);
    Log.err("[weather-optimizer] v" + VERSION + " splash: " + splashErr);
}

// Поля Java-объектов в Rhino бывают обёрнуты: приводим к обычным значениям явно
function windOf(state) {
    var wv = state.windVector;
    if (typeof wv === "function") wv = state.windVector();
    return wv;
}

// Брызги, как drawSplashes в ванили. Вызывается игрой на слое debris (под юнитами).
// Живут splashTimeScale тиков, потом прыгают на новое место.
// На воде рисуется спрайт всплеска, на твёрдой земле две расходящиеся чёрточки.
function drawSplashes(item) {
    dbgCalls++;
    dbgCand = 0;
    dbgNull = 0;
    dbgOth = 0;
    var left = item.sL, right = item.sR, bottom = item.sB, top = item.sT;
    var inten = item.sI, op = item.sO;

    var m = 8;
    var tx0 = Math.floor((left - m) / TILE);
    var tx1 = Math.floor((right + m) / TILE);
    var ty0 = Math.floor((bottom - m) / TILE);
    var ty1 = Math.floor((top + m) / TILE);
    var tiles = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);

    // В ванили брызг вдвое меньше, чем капель
    var ns = Math.ceil(TILE * TILE / item.density * inten * 0.5);
    ns = Math.min(ns, TABLE, Math.floor(MAX_ITER / tiles));
    if (ns <= 0) return;

    var ts = Time.time / item.splashScale;
    for (var i = 0; i < ns; i++) {
        var tt = ts + ph[i];
        var cyc = Math.floor(tt);
        lf[i] = tt - cyc;
        sxl[i] = mod(px[i] + cyc * 953, TILE);
        syl[i] = mod(py[i] - cyc * 453, TILE);
    }

    var c = item.color;
    var liquid = item.liquid;
    var regs = item.weather.splashes;
    var nreg = regs.length;
    var lookups = SPLASH_LOOKUPS;
    var g = 0, w = 0;

    Lines.stroke(item.stroke);

    for (var iy = ty0; iy <= ty1; iy++) {
        var oy = iy * TILE;
        for (var ix = tx0; ix <= tx1; ix++) {
            var ox = ix * TILE;
            for (var j = 0; j < ns; j++) {
                var x = ox + sxl[j];
                if (x < left - m || x > right + m) continue;
                var y = oy + syl[j];
                if (y < bottom - m || y > top + m) continue;

                var life = lf[j];

                // Метка почти невидима в начале и в конце жизни: не тратим на неё проверку пола
                var ga = (1 - Math.abs(life - 0.5) * 2) * op;
                if (life < 0.03 || life > 0.97) {
                    if (ga < 0.03) continue;
                }

                if (lookups <= 0) {
                    lastG = g;
                    lastW = w;
                    return;
                }
                lookups--;
                dbgCand++;

                // Каждая метка обрабатывается отдельно: ошибка в одной не отключает остальные
                var kind = 0; // 0 ничего, 1 вода, 2 земля
                var floor = null;
                try {
                    var tile = Vars.world.tileWorld(x, y);
                    if (tile == null) {
                        dbgNull++;
                        continue;
                    }
                    floor = tile.floor();
                    var ld = floor.liquidDrop;
                    if (ld == liquid) {
                        kind = 1;
                    } else if (ld == null && !floor.solid) {
                        kind = 2;
                    } else {
                        dbgOth++;
                    }
                } catch (e1) {
                    // Не смогли прочитать пол: рисуем как обычную землю
                    softErr(e1);
                    kind = 2;
                }

                if (kind == 1) {
                    // Вода: спрайт всплеска нужного кадра
                    try {
                        var wc = Tmp.c1.set(floor.mapColor).mul(1.5);
                        Draw.color(wc.r, wc.g, wc.b, op);
                        Draw.rect(regs[Math.floor(life * (nreg - 1))], x, y);
                        w++;
                    } catch (e2) {
                        softErr(e2);
                        kind = 2;
                    }
                }

                if (kind == 2) {
                    // Земля: две расходящиеся чёрточки под 45 и 135 градусов
                    try {
                        Draw.color(c.r, c.g, c.b, ga);
                        var sp = 0.7071 * (1 + 5 * life);
                        var ln = 3 * (1 - life);
                        Lines.lineAngle(x + sp, y + sp, 45, ln);
                        Lines.lineAngle(x - sp, y + sp, 135, ln);
                        g++;
                    } catch (e3) {
                        softErr(e3);
                    }
                }
            }
        }
    }

    lastG = g;
    lastW = w;
}

// Java-обёртка над функцией брызг, создаётся один раз на каждую погоду
function makeSplashRunnable(item) {
    var fn = function() {
        if (splashFailed) return;
        try {
            drawSplashes(item);
        } catch (e) {
            splashFail(e);
        }
        Draw.reset();
    };

    try {
        return new Packages.java.lang.Runnable({ run: fn });
    } catch (e2) {
        return fn;
    }
}

Events.on(WorldLoadEvent, function() {
    diagStart = 0;
    diagNext = 0;
    diagCount = 0;
});

Events.on(ClientLoadEvent, function() {
    var list = Vars.content.getBy(ContentType.weather);

    list.each(function(w) {
        // Дождь: RainWeather (есть splashTimeScale). Это НЕ ParticleWeather.
        var rain = w.splashTimeScale !== undefined;
        // Снег, бури и т.п.: ParticleWeather с частицами.
        // Туман (drawParticles = false) не трогаем: он рисуется шумом, это дёшево.
        var particle = !rain && w.particleRegion !== undefined && w.drawParticles === true;

        if (!rain && !particle) return;

        var item = {
            weather: w,
            rain: rain,
            density: w.density,
            color: w.color,
            opm: w.opacityMultiplier,
            xs: w.xspeed,
            ys: w.yspeed,
            smin: w.sizeMin,
            smax: w.sizeMax
        };

        if (rain) {
            item.stroke = w.stroke;
            item.liquid = w.liquid;
            item.splashScale = w.splashTimeScale;
            item.ang = [];
            for (var i = 0; i < TABLE; i++) {
                // Как в drawRain: Angles.angle(xspeed * scl2, -yspeed * scl)
                item.ang.push(Angles.angle(item.xs * k2[i], -item.ys * k1[i]));
            }
            item.sL = 0; item.sR = 0; item.sB = 0; item.sT = 0; item.sI = 0; item.sO = 0;
            item.splashRun = makeSplashRunnable(item);
        } else {
            item.amin = w.minAlpha;
            item.amax = w.maxAlpha;
            item.wind = w.useWindVector;
            item.baseSpeed = w.baseSpeed;
            // Покачивание и вращение, как в drawParticles
            item.sscl = [];
            item.smag = [];
            item.rot = [];
            for (var j = 0; j < TABLE; j++) {
                item.sscl.push(w.sinSclMin + Math.random() * (w.sinSclMax - w.sinSclMin));
                item.smag.push(w.sinMagMin + Math.random() * (w.sinMagMax - w.sinMagMin));
                item.rot.push(w.randomParticleRotation ? Math.random() * 360 : 0);
            }
        }

        items.push(item);

        // Глушим родной рендер: при такой плотности total = (int)(area / density * intensity) = 0
        w.density = OFF;
    });

    Log.info("[weather-optimizer] v" + VERSION + " loaded, weathers replaced: " + items.length);
});

function drawAll(r) {
    var cam = Core.camera;
    var left = cam.position.x - cam.width / 2;
    var right = left + cam.width;
    var bottom = cam.position.y - cam.height / 2;
    var top = bottom + cam.height;
    var t = Time.time;
    var wa = Number(r.weatherAlpha);
    var drew = false;

    rainDrawn = 0;
    Draw.z(Layer.weather);

    for (var k = 0; k < items.length; k++) {
        var item = items[k];
        var state = item.weather.instance();
        if (state == null) continue;

        var inten = Number(state.intensity);
        var op = Number(state.opacity);
        if (!(op > 0.01) || !(inten > 0)) continue;

        var m = item.smax;  // запас на размер частицы
        var tx0 = Math.floor((left - m) / TILE);
        var tx1 = Math.floor((right + m) / TILE);
        var ty0 = Math.floor((bottom - m) / TILE);
        var ty1 = Math.floor((top + m) / TILE);
        var tiles = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);

        // Столько же частиц на единицу площади, сколько в ванили: area / density * intensity
        var n = Math.ceil(TILE * TILE / item.density * inten);
        n = Math.min(n, TABLE, Math.floor(MAX_ITER / tiles));
        if (n <= 0) continue;
        drew = true;

        // Скорость: у дождя и обычных частиц своя, у бурь берётся из ветра
        var wx, wy;
        if (item.rain) {
            wx = item.xs;
            wy = -item.ys;
        } else if (item.wind) {
            var sp = item.baseSpeed * inten;
            var wv = windOf(state);
            wx = Number(wv.x) * sp;
            wy = Number(wv.y) * sp;
        } else {
            wx = item.xs;
            wy = item.ys;
        }

        // Положение внутри плитки считаем один раз, дальше копируем на все плитки
        if (item.rain) {
            for (var i = 0; i < n; i++) {
                lx[i] = mod(sx[i] + t * wx * k2[i], TILE);
                ly[i] = mod(sy[i] + t * wy * k1[i], TILE);
            }
        } else {
            for (var i2 = 0; i2 < n; i2++) {
                var yy = sy[i2] + t * wy * k1[i2];
                // Как в ванили: x += Mathf.sin(y, scl, mag) до заворачивания
                lx[i2] = mod(sx[i2] + t * wx * k2[i2] + Math.sin(yy / item.sscl[i2]) * item.smag[i2], TILE);
                ly[i2] = mod(yy, TILE);
            }
        }

        var c = item.color;
        var span = item.smax - item.smin;
        var reg = null;
        var a = 0;

        if (item.rain) {
            a = op * wa * item.opm;
            Lines.stroke(item.stroke);
        } else {
            reg = item.weather.region;
            if (reg == null) continue;
        }

        for (var iy = ty0; iy <= ty1; iy++) {
            var oy = iy * TILE;
            for (var ix = tx0; ix <= tx1; ix++) {
                var ox = ix * TILE;
                for (var j = 0; j < n; j++) {
                    var x = ox + lx[j];
                    if (x < left - m || x > right + m) continue;
                    var y = oy + ly[j];
                    if (y < bottom - m || y > top + m) continue;

                    if (item.rain) {
                        Draw.color(c.r, c.g, c.b, a * al[j]);
                        Lines.lineAngle(x, y, item.ang[j], (item.smin + sz[j] * span) / 2);
                        rainDrawn++;
                    } else {
                        var s = item.smin + sz[j] * span;
                        Draw.color(c.r, c.g, c.b, (item.amin + al[j] * (item.amax - item.amin)) * op);
                        Draw.rect(reg, x, y, s, s, item.rot[j]);
                    }
                }
            }
        }

        // Брызги ставим в очередь на слой debris, как это делает ваниль
        if (item.rain && SPLASH && !splashFailed) {
            item.sL = left; item.sR = right; item.sB = bottom; item.sT = top;
            item.sI = inten; item.sO = op;
            try {
                Draw.draw(Layer.debris, item.splashRun);
                dbgQueued++;
            } catch (es) {
                splashFail(es);
            }
        }
    }

    Draw.reset();
    return drew;
}

// Диагностика: через 8 секунд после входа в мир, потом ещё 3 раза каждые 8 секунд
function diag(drew) {
    if (!SHOW_STATUS || diagCount >= 4 || !drew) return;
    if (splashErr == "") return; // показываем окошко только если была ошибка

    var now = Time.millis();
    if (diagStart == 0) {
        diagStart = now;
        diagNext = now + 8000;
        return;
    }
    if (splashErr == "" && now < diagNext) return;

    diagCount++;
    diagNext = now + 8000;
    var txt = "Weather v" + VERSION + " | rain " + rainDrawn +
        " | queued " + dbgQueued + " calls " + dbgCalls +
        " | cand " + dbgCand + " null " + dbgNull + " other " + dbgOth +
        " | ground " + lastG + " water " + lastW;
    if (dbgName != "") txt += " | floor " + dbgName;
    if (splashErr != "") txt += " | SPLASH ERROR: " + splashErr;
    // Окошко с кнопкой OK: не пропадает само, можно спокойно сфотографировать
    if (diagCount == 1) {
        try {
            Vars.ui.showInfo(txt);
        } catch (x) {
            toast(txt, 10);
        }
    } else {
        toast(txt, 7);
    }
}

Events.run(Trigger.draw, function() {
    if (failed || items.length == 0) return;
    if (!Vars.state.isGame()) return;

    var r = Vars.renderer;
    if (!r.drawWeather || r.weatherAlpha <= 0.0001) return;
    if (!Core.settings.getBool("showweather", true)) return;

    try {
        diag(drawAll(r));
    } catch (e) {
        fail("draw", e);
    }
});
