// Checks that the Custom theme keeps every text colour at 4.5:1 contrast (WCAG AA) or better on
// each background it is drawn on, for 20,000 random colour pairs plus a few hard greys.
// Run: node --experimental-strip-types tests/theme/palette.check.mts   (Node 22.6 or later)
import { customPalette, contrast } from '../../src/app/theme/customTheme.ts';
const rnd = () =>
  '#' +
  Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .padStart(6, '0')
    .toUpperCase();
const N = 20000;
const byCheck: Record<string, { fails: number; worst: number; ex: string }> = {};
const grey = ['#000000', '#FFFFFF', '#777777', '#808080', '#767676', '#595959', '#1A1A1A'];
for (let i = 0; i < N; i++) {
  const c =
    i < grey.length ** 2
      ? { background: grey[i % grey.length], accent: grey[Math.floor(i / grey.length)] }
      : { background: rnd(), accent: rnd() };
  const p = customPalette(c);
  const checks: [string, string, string][] = [];
  for (const g of ['Background', 'Surface', 'SurfaceVariant'] as const)
    for (const k of ['Container', 'ContainerHover', 'ContainerActive'] as const)
      checks.push([`${g}.${k}`, p[g].OnContainer, p[g][k]]);
  for (const k of ['Main', 'MainHover', 'MainActive'] as const)
    checks.push(
      [`Primary.${k}`, p.Primary.OnMain, p.Primary[k]],
      [`Secondary.${k}`, p.Secondary.OnMain, p.Secondary[k]]
    );
  for (const k of ['Container', 'ContainerHover', 'ContainerActive'] as const)
    checks.push(
      [`Primary.${k}`, p.Primary.OnContainer, p.Primary[k]],
      [`Secondary.${k}`, p.Secondary.OnContainer, p.Secondary[k]]
    );
  for (const [what, fg, bg] of checks) {
    const r = contrast(fg, bg);
    const b = (byCheck[what] ??= { fails: 0, worst: 99, ex: '' });
    if (r < 4.5) b.fails++;
    if (r < b.worst) {
      b.worst = r;
      b.ex = JSON.stringify(c);
    }
  }
}
let failed = 0;
for (const [k, v] of Object.entries(byCheck)) {
  failed += v.fails;
  console.log(
    k.padEnd(30),
    'under 4.5:',
    String(v.fails).padStart(5),
    ' worst',
    v.worst.toFixed(2),
    v.worst < 4.5 ? v.ex : ''
  );
}
if (failed) {
  console.error(`${failed} checks under 4.5:1`);
  process.exit(1);
}
console.log('ok: all text has at least 4.5:1 contrast');
