/**
 * The settings screen's stylesheet and its two fonts, read when the screen is
 * first opened, not as the app starts. A .cjs file, as an import would read them
 * at once.
 */
exports.sheet = () => require('./settings.css');
exports.fonts = () => [[require('./fonts/barlow-500.woff'), '500'], [require('./fonts/barlow-600.woff'), '600']];
