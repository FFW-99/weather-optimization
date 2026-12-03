// ============================================================
//  Weather Optimization  v2.6
//  Логика:
//   - Старт: родная погода игры (как в ванили).
//   - Раз в 5 секунд мерим средний FPS.
//   - FPS ниже 47: включаем нашу лёгкую погоду и понижаем её качество.
//   - FPS 47 и выше: повышаем качество нашей погоды до максимума.
//   - На максимуме нашу погоду убираем и возвращаем родную (ваниль).
//  Плюс: частицы привязаны к миру (зум их не ускоряет), брызги как в ванили,
//  при ошибке мод возвращает родную погоду и пишет текст ошибки.
//  Сверено с исходниками Mindustry: Weather, RainWeather, ParticleWeather, Renderer.
// ============================================================
var VERSION = "2.6";

// ---- Настройки ----
var MIN_FPS = 47;         // ниже: понижаем качество, выше или равно: повышаем
var CHECK_EVERY = 5;      // как часто принимаем решение, сек
var WARMUP = 6;           // прогрев после входа в мир: FPS не оцениваем, сек
var QMIN = 0.08;          // минимальное качество нашей погоды (доля от ванили)
var DOWN = 0.8;           // во сколько раз понижаем качество за один шаг
var UP = 0.08;            // на сколько повышаем качество за один шаг
var RETRY_START = 60;     // через сколько сек пробуем вернуть ваниль после неудачи
var RETRY_MAX = 600;      // максимум ожидания между пробами ванили, сек
var MAX_ITER = 6000;      // жёсткий предел проверок частиц за кадр
var SPLASH = true;        // брызги от капель
var SPLASH_LOOKUPS = 150; // максимум проверок пола под брызгами за кадр
var SHOW_STATUS = true;   // всплывашка раз в 5 сек (для тестов, потом поставь false)

var TILE = 512;           // размер плитки мира в юнитах
var TABLE = 400;          // размер таблицы случайных чисел
var OFF = 1e9;            // "плотность", при которой родной рендер рисует 0 частиц

var MODE_VANILLA = 0;     // работает родная погода игры
var MODE_MOD = 1;         // работает наша лёгкая погода

// ---- Таблицы случайных чисел (создаются один раз) ----
var sx = [], sy = [], k1 = [], k2 = [], sz = [], al = [], lx = [], ly = [];
var px = [], py = [], ph = [], sxl = [], syl = [], lf = [];
for (var q = 0; q < TABLE; q++) {
    sx.push(Math.random() * TILE);
    sy.push(Math.random() * TILE);
    k1.push(0.5 + Math.random() * 0.5);
    k2.push(0.5 + Math.random() * 0.5);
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
var ctlFailed = false;
var splashFailed = false;
var lastError = "";

// ---- Состояние ----
var mode = MODE_VANILLA;
var Q = 1.0;                  // качество нашей погоды, 1 = плотность как в ванили
var grace = WARMUP;           // прогрев после входа в мир
var winT = 0;                 // время текущего окна измерения FPS, сек
var winF = 0;                 // кадров в текущем окне
var retryWait = RETRY_START;  // сколько ждать до следующей пробы ванили
var blockedUntil = 0;         // до какого момента (сек) ваниль не пробуем
var triedVanilla = false;     // только что вернули ваниль и ждём, потянет ли она
var drawnCount = 0;           // сколько частиц нарисовано в последнем кадре

function mod(v, m) {
    return ((v % m) + m) % m;
}

function shortErr(e) {
    return String(e).substring(0, 90);
}

// Переключение: в режиме MOD родной рендер глушится (total = (int)(area / density * intensity) = 0),
// в режиме VANILLA возвращается исходная плотность
function setMode(m) {
    mode = m;
    for (var i = 0; i < items.length; i++) {
        items[i].weather.density = (m == MODE_MOD) ? OFF : items[i].density;
    }
}

// Любая ошибка отрисовки: возвращаем родную погоду игры, чтобы погода не пропадала совсем
function fail(where, e) {
    failed = true;
    lastError = where + ": " + shortErr(e);
    Log.err("[weather-optimizer] v" + VERSION + " " + lastError);
    setMode(MODE_VANILLA);

    try {
        Vars.ui.showInfoToast("Weather mod error, vanilla weather restored: " + lastError, 8);
    } catch (x) {}
}

// Поля Java-объектов в Rhino бывают обёрнуты: приводим к обычным числам явно
function windOf(state) {
    var wv = state.windVector;
    if (typeof wv === "function") wv = state.windVector();
    return wv;
}

// При входе в мир FPS временно проседает из-за загрузки: не считаем это виной погоды
Events.on(WorldLoadEvent, function() {
    grace = WARMUP;
    winT = 0;
    winF = 0;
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
                item.ang.push(Angles.angle(item.xs * k2[i], -item.ys * k1[i]));
            }
        } else {
            item.amin = w.minAlpha;
            item.amax = w.maxAlpha;
            item.wind = w.useWindVector;
            item.baseSpeed = w.baseSpeed;
        }

        items.push(item);
        // Плотность не трогаем: старт в режиме ваниль
    });

    Log.info("[weather-optimizer] v" + VERSION + " loaded, weathers managed: " + items.length + ", mode: vanilla");
});

// Брызги: как drawSplashes в ванили. Живут splashTimeScale тиков, потом прыгают на новое место.
// На воде рисуется спрайт всплеска, на твёрдой земле две короткие чёрточки.
function drawSplashes(item, inten, op, left, right, bottom, top) {
    var m = 8;
    var tx0 = Math.floor((left - m) / TILE);
    var tx1 = Math.floor((right + m) / TILE);
    var ty0 = Math.floor((bottom - m) / TILE);
    var ty1 = Math.floor((top + m) / TILE);
    var tiles = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);

    // В ванили брызг вдвое меньше, чем капель
    var ns = Math.ceil(TILE * TILE / item.density * inten * 0.5 * Q);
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
                    drawnCount++;
                } else if (floor.liquidDrop == null && !floor.solid) {
                    // Земля: две расходящиеся чёрточки
                    Draw.color(c.r, c.g, c.b, (1 - Math.abs(life - 0.5) * 2) * op);
                    var sp = 0.7071 * (1 + 5 * life);
                    var ln = 3 * (1 - life);
                    Lines.lineAngle(x + sp, y + sp, 45, ln);
                    Lines.lineAngle(x - sp, y + sp, 135, ln);
                    drawnCount++;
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

    drawnCount = 0;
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

        // Частиц на одну плитку: как в ванили (по плотности), умноженное на качество Q
        var n = Math.ceil(TILE * TILE / item.density * inten * Q);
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
        for (var i = 0; i < n; i++) {
            lx[i] = mod(sx[i] + t * wx * k2[i], TILE);
            ly[i] = mod(sy[i] + t * wy * k1[i], TILE);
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
                        Draw.rect(reg, x, y, s, s);
                    }
                    drawnCount++;
                }
            }
        }

        // Ошибка в брызгах отключает только брызги, а не всю погоду
        if (item.rain && SPLASH && !splashFailed) {
            try {
                drawSplashes(item, inten, op, left, right, bottom, top);
            } catch (es) {
                splashFailed = true;
                lastError = "splash: " + shortErr(es);
                Log.err("[weather-optimizer] v" + VERSION + " " + lastError);
                Draw.z(Layer.weather);
            }
        }
    }

    Draw.reset();
}

// Есть ли сейчас хоть одна погода из тех, которыми мы управляем
function weatherActive() {
    for (var i = 0; i < items.length; i++) {
        if (items[i].weather.instance() != null) return true;
    }
    return false;
}

// Всплывашка раз в 5 секунд (только для тестов)
function status(fps) {
    if (!SHOW_STATUS) return;
    try {
        var txt = "Weather v" + VERSION + " | ";
        if (mode == MODE_MOD) txt += "MOD " + Math.round(Q * 100) + "% (" + drawnCount + ")";
        else txt += "VANILLA";
        txt += " | FPS " + Math.round(fps);
        if (lastError) txt += " | " + lastError;
        Vars.ui.hudfrag.showToast(txt);
    } catch (e) {}
}

// Решение раз в CHECK_EVERY секунд по среднему FPS за окно
function decide(fps) {
    var now = Time.millis() / 1000;
    var low = fps < MIN_FPS;

    if (mode == MODE_VANILLA) {
        if (low) {
            // Ваниль не тянет: включаем нашу погоду на полной плотности (она легче ванили)
            if (triedVanilla) retryWait = Math.min(retryWait * 2, RETRY_MAX);
            triedVanilla = false;
            blockedUntil = now + retryWait;
            Q = 1;
            setMode(MODE_MOD);
        } else {
            // Ваниль держит FPS: так и остаёмся
            triedVanilla = false;
            retryWait = RETRY_START;
        }
    } else {
        if (low) {
            Q = Math.max(QMIN, Q * DOWN);
        } else if (Q < 1) {
            Q = Math.min(1, Q + UP);
        } else if (now >= blockedUntil) {
            // Качество на максимуме и FPS в норме: убираем нашу погоду, возвращаем родную
            triedVanilla = true;
            setMode(MODE_VANILLA);
        }
    }

    status(fps);
}

// Считаем средний FPS по окну из CHECK_EVERY секунд
function controller() {
    var dt = Core.graphics.getDeltaTime();

    // Прогрев после входа в мир: FPS не оцениваем
    if (grace > 0) {
        grace -= dt;
        winT = 0;
        winF = 0;
        return;
    }

    if (dt > 0.5) return;  // долгие фризы (загрузка, свёрнутая игра) не считаем

    winT += dt;
    winF++;
    if (winT < CHECK_EVERY) return;

    var fps = winF / winT;
    winT = 0;
    winF = 0;
    decide(fps);
}

Events.run(Trigger.draw, function() {
    if (failed || items.length == 0) return;
    if (!Vars.state.isGame()) return;

    var r = Vars.renderer;
    if (!r.drawWeather || r.weatherAlpha <= 0.0001) return;
    if (!Core.settings.getBool("showweather", true)) return;

    var active = false;
    try {
        active = weatherActive();
    } catch (e0) {
        fail("check", e0);
        return;
    }

    // Нет погоды: окно измерения не копим
    if (!active) {
        winT = 0;
        winF = 0;
        return;
    }

    if (mode == MODE_MOD) {
        try {
            drawAll(r);
        } catch (e) {
            fail("draw", e);
            return;
        }
    }

    // Ошибка в управлении не должна отключать саму погоду
    if (!ctlFailed) {
        try {
            controller();
        } catch (e2) {
            ctlFailed = true;
            lastError = "controller: " + shortErr(e2);
            Log.err("[weather-optimizer] v" + VERSION + " " + lastError);
        }
    }
});
