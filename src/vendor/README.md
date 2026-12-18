# Third-party code

Code written outside this project, kept as its authors wrote it so it can be
compared with (and updated from) the original. Changes made here are marked
`[ytaf]` in the files.

| Folder | What | From | License |
| --- | --- | --- | --- |
| `dearrow/` | DeArrow's title formatter (Title Case, Sentence case, emoji and fancy-text cleanup) | [ajayyy/DeArrow](https://github.com/ajayyy/DeArrow) `src/titles/titleFormatter.ts` @ 482cf997, types stripped; vendored by @magicsk in NicholasBly/youtube-webos#200 | GPL-3.0 |
| `bolli/` | DeArrow's Title Case and emoji and fancy-text cleanup without `\p{...}` regular expressions (plain ES5), a port of the formatter above | [aktiwers/bolli-youtube](https://github.com/aktiwers/bolli-youtube) `src/youtube/api/title-format.ts` @ 27445b1 (0.1.382), with an export added | GPL-3.0-only |

`src/dearrow/formatter.js` uses `dearrow/` where the TV can run it (Chrome 64, webOS 5 and newer), and
`bolli/` (through `src/dearrow/formatter-titlecase.js`) on webOS 3 and 4.
