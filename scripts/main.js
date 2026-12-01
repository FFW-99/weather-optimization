Events.on(ClientLoadEvent, function() {
    var targetSpacing = 80;

    Vars.content.weathers().each(function(w) {
        if (w.padding !== undefined) {
            w.padding = 0;
        }
        if (w.useNoise !== undefined) {
            w.useNoise = false;
        }
        if (w.spacing !== undefined && w.spacing < targetSpacing) {
            w.spacing = targetSpacing;
        }
    });
});
