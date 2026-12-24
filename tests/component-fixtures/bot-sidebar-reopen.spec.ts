import { expect, test, type Page } from '@playwright/test'

// Hiding and showing the sidebar moved the Agents list by the height each row lost as its chats
// stopped loading (item 131). Real layout and size observers, so it needs a browser.

// A cold fixture page compiles on first load; give it longer than the default expect timeout.
const LOAD_TIMEOUT = 30_000
const LIST = '[data-bot-sidebar-list]'

test.setTimeout(90_000)

/** The first row on screen and how far the list has scrolled into it. */
function place(page: Page): Promise<{ row: string | null; into: number } | null> {
  return page.evaluate((selector) => {
    const list = document.querySelector(selector)
    if (!list) {
      return null
    }
    const top = list.getBoundingClientRect().top
    const first = Array.from(list.querySelectorAll('[data-bot-sidebar-entry]')).find(
      (row) => row.getBoundingClientRect().bottom > top + 1
    )
    return first
      ? {
          row: first.getAttribute('data-bot-sidebar-entry'),
          into: Math.round(top - first.getBoundingClientRect().top)
        }
      : null
  }, LIST)
}

// Part way down, and at the end, where the row is reached by a jump that is still settling.
for (const [name, turns] of [
  ['part way down', 2],
  ['at the end', 12]
] as const) {
  test(`the Agents list keeps its place ${name} when the sidebar is hidden and shown`, async ({
    page
  }) => {
    await page.goto('/fixtures.html?id=bots/BotSidebarVirtualRows:reopenedScrolled')
    await expect(page.locator('html')).toHaveAttribute('data-fixture-state', 'ready', {
      timeout: LOAD_TIMEOUT
    })
    await page.locator(LIST).hover()
    for (let turn = 0; turn < turns; turn += 1) {
      await page.mouse.wheel(0, 900)
      await page.waitForTimeout(100)
    }
    await expect.poll(async () => (await place(page))?.row).not.toBe('bot-0')
    // Past the list's scroll-idle record of where it is.
    await page.waitForTimeout(400)
    const before = await place(page)

    const toggle = page.getByRole('button', { name: 'Toggle list' })
    for (let time = 0; time < 3; time += 1) {
      await toggle.click()
      await expect(page.locator(LIST)).toHaveCount(0)
      await toggle.click()
      await page.waitForTimeout(1200)
      expect(await place(page)).toEqual(before)
    }
  })
}
