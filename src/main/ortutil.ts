import * as ort from 'onnxruntime-node';

/** Device id: 'cpu' or 'dml:<adapter index>'. */
export function sessionOptions(device: string, threads: number, cpuFallback: boolean): ort.InferenceSession.SessionOptions {
  const eps: ort.InferenceSession.ExecutionProviderConfig[] = [];
  if (device.startsWith('dml:')) eps.push({ name: 'dml', deviceId: Number(device.slice(4)) });
  if (device === 'cpu' || cpuFallback) eps.push('cpu');
  return {
    executionProviders: eps, graphOptimizationLevel: 'all',
    // DirectML requires sequential execution and no memory pattern optimisation
    executionMode: 'sequential', enableMemPattern: false,
    ...(threads > 0 ? { intraOpNumThreads: threads } : {}),
  };
}

export const createSession = (model: string | Uint8Array, device: string, threads = 0, cpuFallback = true) =>
  ort.InferenceSession.create(model as string, sessionOptions(device, threads, cpuFallback));
