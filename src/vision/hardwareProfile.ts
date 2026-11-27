export type HardwareTier = 'full' | 'lite';

export interface HardwareProfile {
  tier: HardwareTier;
  cores: number;
  isSoftwareRenderer: boolean;
  isCpuDelegate: boolean;
}

export interface HeavyFeatureFlags {
  pose: boolean;
  bodyMask: boolean;
  entityCensus: boolean;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
    return (
      renderer.includes('swiftshader') ||
      renderer.includes('llvmpipe') ||
      renderer.includes('software') ||
      renderer.includes('microsoft basic render')
    );
  } catch {
    return false;
  }
}

/**
 * Classifies host hardware once after MediaPipe initializes:
 * - 'full': Modern GPU-accelerated machines (Apple Silicon, discrete/modern integrated GPUs, >=6 cores).
 *           All features enabled by default with zero automatic downgrading or extra clutter.
 * - 'lite': Older/low-core machines, <=4 GB RAM devices, software WebGL, or MediaPipe CPU fallback.
 *           Essential features enabled by default; resource-intensive engines become individually
 *           activatable opt-in controls so the app stays responsive.
 */
export function detectHardwareProfile(isCpuDelegate: boolean): HardwareProfile {
  const cores = navigator.hardwareConcurrency || 4;
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const isSoftwareRenderer = detectSoftwareWebGL();

  const isLite =
    isCpuDelegate ||
    isSoftwareRenderer ||
    cores <= 4 ||
    (typeof deviceMemory === 'number' && deviceMemory <= 4);

  return {
    tier: isLite ? 'lite' : 'full',
    cores,
    isSoftwareRenderer,
    isCpuDelegate,
  };
}

export function getDefaultHeavyFeatures(profile: HardwareProfile): HeavyFeatureFlags {
  if (profile.tier === 'full') {
    return { pose: true, bodyMask: true, entityCensus: true };
  }
  return { pose: false, bodyMask: false, entityCensus: false };
}
