// The spectrum analysis of the scope (analyzeSpectrum of spectrum.ts) in a
// Web Worker, so it doesn't hold up the drawing (see SpectrumAnalyzer). A
// message { id, values, period, options, voltage } is answered with
// { id, result, time } or { id, error }; the values, the voltage and the
// spectrum of the result are transferred, not copied.
//
// A script, not a module (as lvgl-worker.ts): the windows have
// nodeIntegrationInWorker, so it has require; spectrum.js next to it by its
// full path from the URL of this script.
{
    const { fileURLToPath } = require("url") as typeof import("url");
    const spectrum: typeof import("./spectrum") = require(
        fileURLToPath(new URL("spectrum.js", self.location.href))
    );
    const ctx: Worker = self as any;

    ctx.onmessage = (event: MessageEvent) => {
        const { id, values, period, options, voltage } = event.data;
        try {
            const start = performance.now();
            const result = spectrum.analyzeSpectrum(
                values,
                period,
                options,
                voltage
            );
            const time = performance.now() - start;
            ctx.postMessage(
                { id, result, time },
                result ? [result.rms.buffer] : []
            );
        } catch (err: any) {
            ctx.postMessage({ id, error: err?.message || String(err) });
        }
    };
}
