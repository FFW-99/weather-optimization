// ============================================================
//  Weather Optimization  v2.7
//  Погода рисуется по тем же формулам, что в ванили (Weather.java):
//  дождь, брызги, снег и бури с покачиванием, вращением и ветром.
//  Оптимизация: считаем только то, что попадает в экран, и привязываем
//  частицы к миру плитками (зум их не ускоряет). Родной рендер глушится.
//  Сверено с исходниками Mindustry: Weather, RainWeather, ParticleWeather,
//  Weathers, Renderer.
// ============================================================
var VERSION = "2.7";

// ---- Настройки ----
var SPLASH = true;        // брызги от капель
var SPLASH_LOOKUPS = 300; // максимум проверок пола под брызгами за кадр
var MAX_ITER = 8000;      // предел проверок частиц за кадр (срабатывает только при очень сильном отдалении)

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

function mod(v, m) {
    return ((v % m) + m) % m;
}

function shortErr(e) {
    return String(e).substring(0, 90);
}

// Ошибка отрисовки: останавливаем нашу погоду и показываем текст ошибки.
// Родную погоду не возвращаем: на телефоне она даёт около 4 FPS.
function fail(where, e) {
    failed = true;
    var msg = where + ": " + shortErr(e);
    Log.err("[weather-optimizer] v" + VERSION + " " + msg);
    try {
        Vars.ui.showInfoToast("Weather mod v" + VERSION + " error, weather off: " + msg, 8);
    } catch (x) {}
}

// Поля Java-объектов в Rhino бывают обёрнуты: приводим к обычным значениям явно
function windOf(state) {
    var wv = state.windVector;
    if (typeof wv === "function") wv = state.windVector();
    return wv;
}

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

// Брызги, как drawSplashes в ванили. Живут splashTimeScale тиков, потом прыгают на новое место.
// На воде рисуется спрайт всплеска, на твёрдой земле две расходящиеся чёрточки.
function drawSplashes(item, inten, op, left, right, bottom, top) {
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

    Draw.z(Layer.debris);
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

                if (lookups <= 0) {
                    Draw.z(Layer.weather);
                    return;
                }
                lookups--;

                var tile = Vars.world.tileWorld(x, y);
                if (tile == null) continue;

                var floor = tile.floor();
                var life = lf[j];

                if (floor.liquidDrop == liquid) {
                    // Вода: спрайт всплеска нужного кадра
                    Draw.color(Tmp.c1.set(floor.mapColor).mul(1.5).a(op));
                    Draw.rect(regs[Math.floor(life * (nreg - 1))], x, y);
                } else if (floor.liquidDrop == null && !floor.solid) {
                    // Земля: две расходящиеся чёрточки
                    Draw.color(c.r, c.g, c.b, (1 - Math.abs(life - 0.5) * 2) * op);
                    var sp = 0.7071 * (1 + 5 * life);
                    var ln = 3 * (1 - life);
                    Lines.lineAngle(x + sp, y + sp, 45, ln);
                    Lines.lineAngle(x - sp, y + sp, 135, ln);
                }
            }
        }
    }

    Draw.z(Layer.weather);
}

function drawAll(r) {
    var cam = Core.camera;
    var left = cam.position.x - cam.width / 2;
    var right = left + cam.width;
    var bottom = cam.position.y - cam.height / 2;
    var top = bottom + cam.height;
    var t = Time.time;
    var wa = Number(r.weatherAlpha);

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
                    } else {
                        var s = item.smin + sz[j] * span;
                        Draw.color(c.r, c.g, c.b, (item.amin + al[j] * (item.amax - item.amin)) * op);
                        Draw.rect(reg, x, y, s, s, item.rot[j]);
                    }
                }
            }
        }

        // Ошибка в брызгах отключает только брызги, а не всю погоду
        if (item.rain && SPLASH && !splashFailed) {
            try {
                drawSplashes(item, inten, op, left, right, bottom, top);
            } catch (es) {
                splashFailed = true;
                Log.err("[weather-optimizer] v" + VERSION + " splash: " + shortErr(es));
                Draw.z(Layer.weather);
            }
        }
    }

    Draw.reset();
}

Events.run(Trigger.draw, function() {
    if (failed || items.length == 0) return;
    if (!Vars.state.isGame()) return;

    var r = Vars.renderer;
    if (!r.drawWeather || r.weatherAlpha <= 0.0001) return;
    if (!Core.settings.getBool("showweather", true)) return;

    try {
        drawAll(r);
    } catch (e) {
        fail("draw", e);
    }
});
