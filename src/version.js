// webpack's DefinePlugin writes it at build time: the version of package.json,
// with the commit in brackets when FOXTENDED_BUILD gives one ("0.9.1
// (a1b2c3d)"). A source loaded without webpack shows "dev".

/* global __FOXTENDED_VERSION__ */
/** The version of this build, as the settings show it. */
export const VERSION_LABEL = typeof __FOXTENDED_VERSION__ === 'string' ? __FOXTENDED_VERSION__ : 'dev';
