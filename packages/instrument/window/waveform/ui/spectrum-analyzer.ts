// The spectrum analysis (spectrum.ts) in a Web Worker (spectrum-worker.ts),
// off the main thread. The worker is made at the first analysis and stays
// until terminate. If it can't run (it failed to load), the analyses are
// made on the main thread from then on.

import path from "path";
import { pathToFileURL } from "url";

import {
    analyzeSpectrum,
    SpectrumOptions,
    SpectrumResult
} from "instrument/window/waveform/ui/spectrum";

export interface SpectrumAnalysis {
    // undefined: too few samples, an error or cancelled
    result: SpectrumResult | undefined;
    // of the analysis itself (ms)
    time: number;
    error?: string;
    // by terminate, before the result came
    cancelled?: boolean;
}

export class SpectrumAnalyzer {
    private worker: Worker | undefined;
    private failed = false;
    private nextId = 1;
    private pending = new Map<number, (analysis: SpectrumAnalysis) => void>();

    // The values and the voltage (see analyzeSpectrum) go to the worker
    // (transferred: empty here after this).
    analyze(
        values: Float32Array,
        period: number,
        options: SpectrumOptions,
        voltage?: Float32Array
    ): Promise<SpectrumAnalysis> {
        const worker = this.getWorker();
        if (!worker) {
            const start = performance.now();
            const result = analyzeSpectrum(values, period, options, voltage);
            return Promise.resolve({
                result,
                time: performance.now() - start
            });
        }
        const id = this.nextId++;
        return new Promise(resolve => {
            this.pending.set(id, resolve);
            worker.postMessage(
                { id, values, period, options, voltage },
                voltage ? [values.buffer, voltage.buffer] : [values.buffer]
            );
        });
    }

    // the worker ends, the analyses in it are cancelled
    terminate() {
        if (this.worker) {
            this.worker.terminate();
            this.worker = undefined;
        }
        this.resolveAll({ result: undefined, time: 0, cancelled: true });
    }

    private getWorker() {
        if (!this.worker && !this.failed) {
            try {
                const worker = new Worker(
                    pathToFileURL(path.join(__dirname, "spectrum-worker.js"))
                        .href
                );
                worker.onmessage = (event: MessageEvent) => {
                    const { id, result, time, error } = event.data;
                    const resolve = this.pending.get(id);
                    if (resolve) {
                        this.pending.delete(id);
                        resolve({ result, time: time ?? 0, error });
                    }
                };
                worker.onerror = (event: ErrorEvent) => {
                    console.error("Spectrum worker failed:", event.message);
                    this.failed = true;
                    worker.terminate();
                    if (this.worker == worker) {
                        this.worker = undefined;
                    }
                    this.resolveAll({
                        result: undefined,
                        time: 0,
                        error: event.message || "the worker failed"
                    });
                };
                this.worker = worker;
            } catch (err) {
                console.error("Spectrum worker failed:", err);
                this.failed = true;
            }
        }
        return this.worker;
    }

    private resolveAll(analysis: SpectrumAnalysis) {
        const pending = Array.from(this.pending.values());
        this.pending.clear();
        for (const resolve of pending) {
            resolve(analysis);
        }
    }
}
