import { test, expect } from '@playwright/test';

const BASE_URL = 'http://100.111.150.48:5174';

test.describe('Figure Panel UI/UX Revamp', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');
  });

  test('All 5 tabs exist and are accessible', async ({ page }) => {
    const tabs = page.locator('[role="tab"][data-figure-tab]');
    await expect(tabs).toHaveCount(5);

    const tabNames = await tabs.evaluateAll(tabs => tabs.map(t => t.getAttribute('data-figure-tab')));
    expect(tabNames).toEqual(['general', 'axes', 'spines', 'colorbar', 'styles']);
  });

  test('Tab switching works with correct ARIA states', async ({ page }) => {
    const tabs = page.locator('[role="tab"][data-figure-tab]');
    const panels = page.locator('[role="tabpanel"]');

    // Test each tab
    for (const tabName of ['general', 'axes', 'spines', 'colorbar', 'styles']) {
      const tab = tabs.filter({ hasText: tabName.charAt(0).toUpperCase() + tabName.slice(1) });
      await tab.click();

      // Check ARIA states
      const allTabs = await tabs.all();
      for (const t of allTabs) {
        const name = await t.getAttribute('data-figure-tab');
        const selected = await t.getAttribute('aria-selected');
        const active = await t.getAttribute('active');

        if (name === tabName) {
          expect(selected).toBe('true');
          expect(active).toBe('');
        } else {
          expect(selected).toBe('false');
          expect(active).toBeNull();
        }
      }

      // Check correct panel is visible
      const visiblePanel = panels.filter({ hasNot: page.locator('[hidden]') });
      await expect(visiblePanel).toHaveAttribute('id', `figure-tab-${tabName}`);
    }
  });

  test('General tab has size, layout, theme, and visibility controls', async ({ page }) => {
    await page.locator('[role="tab"][data-figure-tab="general"]').click();

    // Size inputs
    await expect(page.locator('[data-figure-size="width"]')).toBeVisible();
    await expect(page.locator('[data-figure-size="height"]')).toBeVisible();

    // Layout select
    await expect(page.locator('[data-figure-layout]')).toBeVisible();

    // Theme select
    await expect(page.locator('[data-figure-theme]')).toBeVisible();

    // Toggle switches
    await expect(page.locator('[data-figure-grid]')).toBeVisible();
    await expect(page.locator('[data-figure-axes]')).toBeVisible();
    await expect(page.locator('[data-figure-frame]')).toBeVisible();
    await expect(page.locator('[data-figure-legend]')).toBeVisible();
  });

  test('Axes tab has scale, ticks, minor ticks, format, precision, positions', async ({ page }) => {
    await page.locator('[role="tab"][data-figure-tab="axes"]').click();

    // Scale selects
    await expect(page.locator('[data-figure-scale="x"]')).toBeVisible();
    await expect(page.locator('[data-figure-scale="y"]')).toBeVisible();

    // Tick direction
    await expect(page.locator('[data-figure-ticks]')).toBeVisible();

    // Minor ticks toggles
    await expect(page.locator('[data-figure-x-minor-ticks]')).toBeVisible();
    await expect(page.locator('[data-figure-y-minor-ticks]')).toBeVisible();
    await expect(page.locator('[data-figure-minor-tick-count]')).toBeVisible();

    // Tick format
    await expect(page.locator('[data-figure-x-tick-format]')).toBeVisible();
    await expect(page.locator('[data-figure-y-tick-format]')).toBeVisible();

    // Precision
    await expect(page.locator('[data-figure-x-tick-precision]')).toBeVisible();
    await expect(page.locator('[data-figure-y-tick-precision]')).toBeVisible();

    // Custom positions
    await expect(page.locator('[data-figure-x-tick-positions]')).toBeVisible();
    await expect(page.locator('[data-figure-y-tick-positions]')).toBeVisible();

    // Help text
    await expect(page.locator('.figure-help-text')).toBeVisible();
  });

  test('Spines tab has spine toggles and presets', async ({ page }) => {
    await page.locator('[role="tab"][data-figure-tab="spines"]').click();

    // Spine toggles with icons
    await expect(page.locator('[data-figure-spine-bottom]')).toBeVisible();
    await expect(page.locator('[data-figure-spine-top]')).toBeVisible();
    await expect(page.locator('[data-figure-spine-left]')).toBeVisible();
    await expect(page.locator('[data-figure-spine-right]')).toBeVisible();

    // Preset buttons
    await expect(page.locator('[data-spine-preset="frame"]')).toBeVisible();
    await expect(page.locator('[data-spine-preset="axes"]')).toBeVisible();
    await expect(page.locator('[data-spine-preset="none"]')).toBeVisible();
  });

  test('Spine presets work correctly', async ({ page }) => {
    await page.locator('[role="tab"][data-figure-tab="spines"]').click();

    // Test Frame preset (all on)
    await page.locator('[data-spine-preset="frame"]').click();
    await expect(page.locator('[data-figure-spine-bottom]')).toBeChecked();
    await expect(page.locator('[data-figure-spine-top]')).toBeChecked();
    await expect(page.locator('[data-figure-spine-left]')).toBeChecked();
    await expect(page.locator('[data-figure-spine-right]')).toBeChecked();

    // Test Axes preset (bottom + left only)
    await page.locator('[data-spine-preset="axes"]').click();
    await expect(page.locator('[data-figure-spine-bottom]')).toBeChecked();
    await expect(page.locator('[data-figure-spine-top]')).not.toBeChecked();
    await expect(page.locator('[data-figure-spine-left]')).toBeChecked();
    await expect(page.locator('[data-figure-spine-right]')).not.toBeChecked();

    // Test None preset (all off)
    await page.locator('[data-spine-preset="none"]').click();
    await expect(page.locator('[data-figure-spine-bottom]')).not.toBeChecked();
    await expect(page.locator('[data-figure-spine-top]')).not.toBeChecked();
    await expect(page.locator('[data-figure-spine-left]')).not.toBeChecked();
    await expect(page.locator('[data-figure-spine-right]')).not.toBeChecked();
  });

  test('Colorbar tab has normalization, gamma (conditional), and extend', async ({ page }) => {
    await page.locator('[role="tab"][data-figure-tab="colorbar"]').click();

    // Normalization select
    await expect(page.locator('[data-figure-colorbar-normalization]')).toBeVisible();

    // Gamma row (initially hidden for linear)
    const gammaRow = page.locator('[data-colorbar-power]');
    await expect(gammaRow).toBeHidden();

    // Extend select
    await expect(page.locator('[data-figure-colorbar-extend]')).toBeVisible();

    // Help text
    await expect(page.locator('.figure-help-text')).toBeVisible();
  });

  test('Colorbar gamma row shows only for Power normalization', async ({ page }) => {
    await page.locator('[role="tab"][data-figure-tab="colorbar"]').click();

    const normalizationSelect = page.locator('[data-figure-colorbar-normalization]');
    const gammaRow = page.locator('[data-colorbar-power]');

    // Linear - hidden
    await normalizationSelect.selectOption('linear');
    await expect(gammaRow).toBeHidden();

    // Log - hidden
    await normalizationSelect.selectOption('log');
    await expect(gammaRow).toBeHidden();

    // Symlog - hidden
    await normalizationSelect.selectOption('symlog');
    await expect(gammaRow).toBeHidden();

    // Power - visible
    await normalizationSelect.selectOption('power');
    await expect(gammaRow).toBeVisible();
  });

  test('Styles tab has preset dropdown, name input, save/clear buttons', async ({ page }) => {
    await page.locator('[role="tab"][data-figure-tab="styles"]').click();

    await expect(page.locator('[data-style-preset]')).toBeVisible();
    await expect(page.locator('[data-style-name]')).toBeVisible();
    await expect(page.locator('[data-save-style]')).toBeVisible();
    await expect(page.locator('[data-clear-styles]')).toBeVisible();
  });

  test('Style preset save and load captures all new options', async ({ page }) => {
    // Set up a unique configuration
    await page.locator('[role="tab"][data-figure-tab="colorbar"]').click();
    await page.locator('[data-figure-colorbar-normalization]').selectOption('power');
    await page.locator('[data-figure-colorbar-gamma]').fill('2.5');
    await page.locator('[data-figure-colorbar-extend]').selectOption('both');

    await page.locator('[role="tab"][data-figure-tab="spines"]').click();
    await page.locator('[data-spine-preset="axes"]').click();

    await page.locator('[role="tab"][data-figure-tab="axes"]').click();
    await page.locator('[data-figure-x-minor-ticks]').check();
    await page.locator('[data-figure-y-minor-ticks]').check();
    await page.locator('[data-figure-minor-tick-count]').fill('6');
    await page.locator('[data-figure-x-tick-format]').selectOption('scientific');
    await page.locator('[data-figure-y-tick-format]').selectOption('fixed');
    await page.locator('[data-figure-x-tick-precision]').fill('3');
    await page.locator('[data-figure-y-tick-precision]').fill('4');
    await page.locator('[data-figure-x-tick-positions]').fill('-2, -1, 0, 1, 2');
    await page.locator('[data-figure-y-tick-positions]').fill('-1, 0, 1');

    // Save style
    await page.locator('[role="tab"][data-figure-tab="styles"]').click();
    await page.locator('[data-style-name]').fill('Test Complete Style');
    await page.locator('[data-save-style]').click();

    // Wait for status message
    await expect(page.locator('.status')).toContainText('Saved figure style "Test Complete Style"');

    // Reset to defaults
    await page.locator('[role="tab"][data-figure-tab="colorbar"]').click();
    await page.locator('[data-figure-colorbar-normalization]').selectOption('linear');
    await page.locator('[data-figure-colorbar-gamma]').fill('1');
    await page.locator('[data-figure-colorbar-extend]').selectOption('neither');

    await page.locator('[role="tab"][data-figure-tab="spines"]').click();
    await page.locator('[data-spine-preset="frame"]').click();

    await page.locator('[role="tab"][data-figure-tab="axes"]').click();
    await page.locator('[data-figure-x-minor-ticks]').uncheck();
    await page.locator('[data-figure-y-minor-ticks]').uncheck();
    await page.locator('[data-figure-minor-tick-count]').fill('4');
    await page.locator('[data-figure-x-tick-format]').selectOption('auto');
    await page.locator('[data-figure-y-tick-format]').selectOption('auto');
    await page.locator('[data-figure-x-tick-precision]').fill('2');
    await page.locator('[data-figure-y-tick-precision]').fill('2');
    await page.locator('[data-figure-x-tick-positions]').fill('');
    await page.locator('[data-figure-y-tick-positions]').fill('');

    // Load the preset
    await page.locator('[role="tab"][data-figure-tab="styles"]').click();
    await page.locator('[data-style-preset]').selectOption('Test Complete Style');

    // Verify all settings restored
    await page.locator('[role="tab"][data-figure-tab="colorbar"]').click();
    await expect(page.locator('[data-figure-colorbar-normalization]')).toHaveValue('power');
    await expect(page.locator('[data-figure-colorbar-gamma]')).toHaveValue('2.5');
    await expect(page.locator('[data-figure-colorbar-extend]')).toHaveValue('both');
    await expect(page.locator('[data-colorbar-power]')).toBeVisible();

    await page.locator('[role="tab"][data-figure-tab="spines"]').click();
    await expect(page.locator('[data-figure-spine-bottom]')).toBeChecked();
    await expect(page.locator('[data-figure-spine-top]')).not.toBeChecked();
    await expect(page.locator('[data-figure-spine-left]')).toBeChecked();
    await expect(page.locator('[data-figure-spine-right]')).not.toBeChecked();

    await page.locator('[role="tab"][data-figure-tab="axes"]').click();
    await expect(page.locator('[data-figure-x-minor-ticks]')).toBeChecked();
    await expect(page.locator('[data-figure-y-minor-ticks]')).toBeChecked();
    await expect(page.locator('[data-figure-minor-tick-count]')).toHaveValue('6');
    await expect(page.locator('[data-figure-x-tick-format]')).toHaveValue('scientific');
    await expect(page.locator('[data-figure-y-tick-format]')).toHaveValue('fixed');
    await expect(page.locator('[data-figure-x-tick-precision]')).toHaveValue('3');
    await expect(page.locator('[data-figure-y-tick-precision]')).toHaveValue('4');
    await expect(page.locator('[data-figure-x-tick-positions]')).toHaveValue('-2, -1, 0, 1, 2');
    await expect(page.locator('[data-figure-y-tick-positions]')).toHaveValue('-1, 0, 1');
  });

  test('Dark mode renders correctly', async ({ page }) => {
    // Switch to dark mode
    await page.locator('button[aria-label="Switch to dark mode"]').click();
    await page.waitForTimeout(100);

    // Check tabs
    await page.locator('[role="tab"][data-figure-tab="general"]').click();
    await expect(page.locator('[data-figure-theme]')).toHaveCSS('background-color', 'rgb(32, 50, 56)'); // var(--control-surface)

    await page.locator('[role="tab"][data-figure-tab="spines"]').click();
    const spineToggle = page.locator('[data-figure-spine-bottom]').locator('..');
    await expect(spineToggle).toHaveCSS('background-color', 'rgb(32, 50, 56)');

    await page.locator('[role="tab"][data-figure-tab="colorbar"]').click();
    await expect(page.locator('[data-figure-colorbar-normalization]')).toHaveCSS('background-color', 'rgb(32, 50, 56)');
  });

  test('Mobile responsive layout', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.waitForTimeout(100);

    await page.locator('[role="tab"][data-figure-tab="general"]').click();

    // Tabs should be visible and usable
    await expect(page.locator('[role="tab"][data-figure-tab="axes"]')).toBeVisible();

    // Controls should have mobile heights
    const widthInput = page.locator('[data-figure-size="width"]');
    await expect(widthInput).toHaveCSS('min-height', '40px');
  });

  test('3D mode hides figure panel', async ({ page }) => {
    // Click 3D button
    await page.locator('button:has-text("3D")').click();
    await page.waitForTimeout(200);

    // Figure panel should be hidden
    await expect(page.locator('.figure-panel')).toBeHidden();

    // Switch back to 2D
    await page.locator('button:has-text("2D")').click();
    await page.waitForTimeout(200);

    // Figure panel should be visible again
    await expect(page.locator('.figure-panel')).toBeVisible();
  });

  test('Toggle switches work visually', async ({ page }) => {
    await page.locator('[role="tab"][data-figure-tab="general"]').click();

    const gridToggle = page.locator('[data-figure-grid]');
    const track = gridToggle.locator('..').locator('.toggle-track');

    // Initially checked
    await expect(gridToggle).toBeChecked();
    await expect(track).toHaveCSS('background-color', 'rgb(8, 124, 135)'); // #087c87

    // Uncheck
    await gridToggle.uncheck();
    await expect(gridToggle).not.toBeChecked();
    await expect(track).toHaveCSS('background-color', 'rgb(205, 218, 218)'); // #cddada

    // Re-check
    await gridToggle.check();
    await expect(gridToggle).toBeChecked();
    await expect(track).toHaveCSS('background-color', 'rgb(8, 124, 135)');
  });
});

test.describe('Graph Spec Round-trip', () => {
  test('Save and load graph spec preserves all figure options', async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState('networkidle');

    // Configure figure
    await page.locator('[role="tab"][data-figure-tab="general"]').click();
    await page.locator('[data-figure-size="width"]').fill('200');
    await page.locator('[data-figure-size="height"]').fill('150');
    await page.locator('[data-figure-theme]').selectOption('night');
    await page.locator('[data-figure-grid]').uncheck();
    await page.locator('[data-figure-frame]').check();

    await page.locator('[role="tab"][data-figure-tab="axes"]').click();
    await page.locator('[data-figure-scale="x"]').selectOption('log');
    await page.locator('[data-figure-x-minor-ticks]').check();
    await page.locator('[data-figure-x-tick-format]').selectOption('fixed');
    await page.locator('[data-figure-x-tick-precision]').fill('3');
    await page.locator('[data-figure-x-tick-positions]').fill('1, 10, 100');

    await page.locator('[role="tab"][data-figure-tab="spines"]').click();
    await page.locator('[data-spine-preset="axes"]').click();

    await page.locator('[role="tab"][data-figure-tab="colorbar"]').click();
    await page.locator('[data-figure-colorbar-normalization]').selectOption('power');
    await page.locator('[data-figure-colorbar-gamma]').fill('0.5');
    await page.locator('[data-figure-colorbar-extend]').selectOption('min');

    // Save JSON
    await page.locator('button:has-text("Save JSON")').click();

    // The save downloads a file - we need to intercept it
    const downloadPromise = page.waitForEvent('download');
    await page.locator('button:has-text("Save JSON")').click();
    const download = await downloadPromise;

    const content = await download.createReadStream();
    let jsonStr = '';
    for await (const chunk of content) {
      jsonStr += chunk.toString();
    }
    const spec = JSON.parse(jsonStr);

    // Verify all figure options in spec
    expect(spec.figure.size.widthMm).toBe(200);
    expect(spec.figure.size.heightMm).toBe(150);
    expect(spec.figure.theme).toBe('night');
    expect(spec.figure.appearance.showGrid).toBe(false);
    expect(spec.figure.appearance.showFrame).toBe(true);
    expect(spec.figure.axisScales.x).toBe('log');
    expect(spec.figure.xAxis.tickFormatter).toBe('fixed');
    expect(spec.figure.xAxis.tickPrecision).toBe(3);
    expect(spec.figure.xAxis.tickPositions).toEqual([1, 10, 100]);
    expect(spec.figure.xAxis.minorTicks).toBe(true);
    expect(spec.figure.spines).toEqual([
      { side: 'bottom', visible: true },
      { side: 'left', visible: true }
    ]);
    expect(spec.figure.colorbar.normalization).toBe('power');
    expect(spec.figure.colorbar.gamma).toBe(0.5);
    expect(spec.figure.colorbar.extend).toBe('min');

    // Now load it back
    await page.locator('button:has-text("Load JSON")').click();
    await page.waitForTimeout(100);

    // Need to upload the file - use file input
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: 'test-spec.json',
      mimeType: 'application/json',
      buffer: Buffer.from(jsonStr)
    });

    await page.waitForTimeout(500);

    // Verify loaded
    await expect(page.locator('[data-figure-size="width"]')).toHaveValue('200');
    await expect(page.locator('[data-figure-size="height"]')).toHaveValue('150');
    await expect(page.locator('[data-figure-theme]')).toHaveValue('night');
    await expect(page.locator('[data-figure-grid]')).not.toBeChecked();
    await expect(page.locator('[data-figure-frame]')).toBeChecked();
    await expect(page.locator('[data-figure-scale="x"]')).toHaveValue('log');
    await expect(page.locator('[data-figure-x-tick-format]')).toHaveValue('fixed');
    await expect(page.locator('[data-figure-x-tick-precision]')).toHaveValue('3');
    await expect(page.locator('[data-figure-x-tick-positions]')).toHaveValue('1, 10, 100');
    await expect(page.locator('[data-figure-x-minor-ticks]')).toBeChecked();

    await page.locator('[role="tab"][data-figure-tab="spines"]').click();
    await expect(page.locator('[data-figure-spine-bottom]')).toBeChecked();
    await expect(page.locator('[data-figure-spine-left]')).toBeChecked();
    await expect(page.locator('[data-figure-spine-top]')).not.toBeChecked();
    await expect(page.locator('[data-figure-spine-right]')).not.toBeChecked();

    await page.locator('[role="tab"][data-figure-tab="colorbar"]').click();
    await expect(page.locator('[data-figure-colorbar-normalization]')).toHaveValue('power');
    await expect(page.locator('[data-figure-colorbar-gamma]')).toHaveValue('0.5');
    await expect(page.locator('[data-figure-colorbar-extend]')).toHaveValue('min');
  });
});