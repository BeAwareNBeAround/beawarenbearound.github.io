import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { label: '320px', viewport: { width: 320, height: 800 } },
  { label: '375px', viewport: { width: 375, height: 900 } },
  { label: '1280px', viewport: { width: 1280, height: 900 } },
];

const LOCALE_BUTTONS = [
  {
    selector: '繁體',
    items: [
      { char: '守', sub: '守候計時' },
      { char: '望', sub: '望清環境' },
      { char: '相', sub: '相助側臥' },
      { char: '助', sub: '適時求助' },
    ],
  },
  {
    selector: '简体',
    items: [
      { char: '守', sub: '守候计时' },
      { char: '望', sub: '观察环境' },
      { char: '相', sub: '护头侧卧' },
      { char: '助', sub: '及时求助' },
    ],
  },
  {
    selector: 'EN',
    items: [
      { char: 'C', sub: 'Calmly' },
      { char: 'A', sub: 'Area' },
      { char: 'R', sub: 'Roll' },
      { char: 'E', sub: 'Emergency' },
    ],
  },
];

test.describe('landing layout and single-row button geometry', () => {
  for (const { label, viewport } of VIEWPORTS) {
    test.describe(`at ${label}`, () => {
      test.use({ viewport });

      test('renders full-width square header, unified 540px container, and 1x4 square action buttons', async ({ page }) => {
        await page.goto('/');

        const geometry = await page.evaluate(() => {
          const header = document.querySelector('.app-header');
          const headerInner = document.querySelector('.app-header-inner');
          const headerStyle = getComputedStyle(header);
          const headerInnerStyle = getComputedStyle(headerInner);
          const headerRect = header.getBoundingClientRect();
          const headerInnerRect = headerInner.getBoundingClientRect();
          const headerPadLeft = parseFloat(headerInnerStyle.paddingLeft);
          const headerPadRight = parseFloat(headerInnerStyle.paddingRight);

          const sectionSelectors = [
            '.header',
            '.grid',
            '.instruction-box',
            '.youtube-container',
            '.install-row',
            '.what-is-guide',
            '.faq-guide',
            '.footer-linktree',
          ];
          const sections = sectionSelectors.map((selector) => {
            const rect = document.querySelector(selector).getBoundingClientRect();
            return { selector, left: rect.left, right: rect.right, width: rect.width };
          });

          const buttons = Array.from(document.querySelectorAll('.grid .btn-toy')).map((button) => {
            const rect = button.getBoundingClientRect();
            const sub = button.querySelector('.btn-toy-sub');
            return {
              x: rect.left,
              y: rect.top,
              width: rect.width,
              height: rect.height,
              subOverflow: sub ? sub.scrollWidth - sub.clientWidth : 0,
            };
          });

          const iframeRect = document.querySelector('.youtube-container iframe').getBoundingClientRect();

          return {
            viewportWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            headerWidth: headerRect.width,
            headerLeft: headerRect.left,
            headerRadiusLeft: headerStyle.borderBottomLeftRadius,
            headerRadiusRight: headerStyle.borderBottomRightRadius,
            headerInnerWidth: headerInnerRect.width,
            headerContentLeft: headerInnerRect.left + headerPadLeft,
            headerContentRight: headerInnerRect.right - headerPadRight,
            sections,
            buttons,
            iframeAspect: iframeRect.width / iframeRect.height,
          };
        });

        // No horizontal overflow
        expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.viewportWidth);

        // Full-width sticky header with square bottom corners
        expect(geometry.headerLeft).toBeCloseTo(0, 1);
        expect(geometry.headerWidth).toBeCloseTo(geometry.viewportWidth, 1);
        expect(geometry.headerRadiusLeft).toBe('0px');
        expect(geometry.headerRadiusRight).toBe('0px');
        expect(geometry.headerInnerWidth).toBeLessThanOrEqual(540.5);

        // Unified container width across header inner content and all landing sections
        const expectedLeft = geometry.sections[0].left;
        const expectedRight = geometry.sections[0].right;
        expect(geometry.headerContentLeft).toBeCloseTo(expectedLeft, 1);
        expect(geometry.headerContentRight).toBeCloseTo(expectedRight, 1);
        for (const section of geometry.sections) {
          expect(section.left).toBeCloseTo(expectedLeft, 1);
          expect(section.right).toBeCloseTo(expectedRight, 1);
        }

        // Single-row 1x4 square action buttons
        expect(geometry.buttons).toHaveLength(4);
        const [first] = geometry.buttons;
        for (let i = 0; i < geometry.buttons.length; i += 1) {
          const btn = geometry.buttons[i];
          expect(btn.y).toBeCloseTo(first.y, 1);
          expect(btn.width).toBeCloseTo(first.width, 1);
          expect(btn.height).toBeCloseTo(btn.width, 1);
          expect(btn.subOverflow).toBeLessThanOrEqual(1);
          if (i > 0) {
            expect(btn.x).toBeGreaterThan(geometry.buttons[i - 1].x + geometry.buttons[i - 1].width);
          }
        }

        // Responsive 16:9 YouTube embed
        expect(geometry.iframeAspect).toBeCloseTo(16 / 9, 1);
      });
    });
  }

  test('renders localized button primary characters and subtitles without clipping at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/');

    for (const locale of LOCALE_BUTTONS) {
      await page.locator('.lang-menu-toggle').click();
      await page.getByRole('menuitem', { name: locale.selector, exact: true }).click();

      const rendered = await page.evaluate(() => Array.from(document.querySelectorAll('.grid .btn-toy')).map((button) => {
        const charEl = button.querySelector('.btn-toy-char');
        const subEl = button.querySelector('.btn-toy-sub');
        return {
          char: charEl?.textContent,
          sub: subEl?.textContent,
          subOverflow: subEl ? subEl.scrollWidth - subEl.clientWidth : 0,
        };
      }));

      expect(rendered.map(({ char, sub }) => ({ char, sub }))).toEqual(locale.items);
      for (const item of rendered) {
        expect(item.subOverflow).toBeLessThanOrEqual(1);
      }
    }
  });
});
