/**
 * Build target. `vite build --mode native` produces the bundle of the Android app (Capacitor);
 * any other mode is the website. The value is a build-time constant, so code behind
 * `isNativeApp` (and its Capacitor imports) is left out of the website bundle.
 */
export const isNativeApp = import.meta.env.MODE === 'native';
