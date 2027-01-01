/**
 * Webpack plugin: fails the build when a bare `require(` is left in an emitted
 * bundle, which would die at load with "require is not defined".
 *
 * package.json sets "type": "module", but Babel's sourceType 'unambiguous'
 * takes a file with no import or export for a script, and
 * @babel/plugin-transform-runtime then injects its helpers as require(). Adding
 * `export {};` to such a file is the fix.
 */
class AssertNoBareRequirePlugin {
  apply(compiler) {
    compiler.hooks.emit.tap('AssertNoBareRequire', (compilation) => {
      // `__webpack_require__`, `n.require`, `.require(` etc. are fine; only a
      // bare identifier `require(` is a problem.
      const BARE_REQUIRE = /(?:^|[^.\w$])require\s*\(/;
      for (const [name, asset] of Object.entries(compilation.assets)) {
        if (!name.endsWith('.js')) continue;
        const source = asset.source();
        if (typeof source !== 'string') continue;
        const m = BARE_REQUIRE.exec(source);
        if (!m) continue;
        const at = m.index;
        compilation.errors.push(
          new Error(
            `[assert-no-bare-require] ${name} contains a bare require() at offset ${at}, ` +
            'which throws "require is not defined" at runtime.\n' +
            `  ...${source.slice(Math.max(0, at - 90), at + 90)}...\n` +
            '  Cause: a src/ file with no import/export is treated as a CommonJS script ' +
            "by Babel's sourceType:'unambiguous'. Add `export {};` to that file."
          )
        );
      }
    });
  }
}

module.exports = { AssertNoBareRequirePlugin };
