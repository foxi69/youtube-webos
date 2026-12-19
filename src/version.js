// The version the settings show under App ("You have
// 0.9.1 (a1b2c3d)"). webpack's DefinePlugin writes it at build time from
// package.json, which the release workflow sets to the version it builds,
// and the commit the workflow builds (FOXTENDED_BUILD; none in a local build); a
// source loaded without webpack shows "dev".

/* global __FOXTENDED_VERSION__ */
/** The version of this build, as the settings show it. */
export const VERSION_LABEL = typeof __FOXTENDED_VERSION__ === 'string' ? __FOXTENDED_VERSION__ : 'dev';
