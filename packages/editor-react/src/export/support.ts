/** Whether this browser can encode video, which exporting needs. */
export function canRenderVideo() {
  return (
    typeof window !== 'undefined' &&
    'VideoEncoder' in window &&
    'OfflineAudioContext' in window
  );
}
