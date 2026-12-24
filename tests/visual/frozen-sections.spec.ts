import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Locks how the frozen Sections 1–3 look and behave (MASTER_SPEC §3, card SC-1.2).
 * If a test fails, the page changed: fix the page, not the baseline.
 */

const HERO = "#top";
const POUR_PIN = "#pour > div";
const PRESS_PIN = "#press > div:last-of-type"; // the first div holds the marquee bands

const heroCounter = (page: Page) => page.locator(`${HERO} span`, { hasText: /^\d{3}$/ });
const activeStory = (page: Page) => page.locator("#pour li[aria-current='step']");
const pressStats = (page: Page) => page.locator("#press [data-num]");

/**
 * Resolves once nothing in Sections 1–3 has moved for 600 ms: scroll position,
 * every inline style and SVG transform GSAP writes, and the frame counter.
 * Scroll position alone is not enough, because scrubbed timelines trail it by up
 * to 0.7 s and the Press impact plays on its own clock.
 */
async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const read = () => {
          const moving = document.querySelectorAll(":is(#top, #pour, #press) :is([style], [transform]):not(.marquee-track)");
          const styles = [...moving].map((el) => `${el.getAttribute("style")}|${el.getAttribute("transform")}`);
          return [window.scrollY, document.querySelector("#top")?.textContent, ...styles].join("\n");
        };
        // Wait only for images with some visible area. The Press photo sits behind
        // a closed iris at first, and the browser does not load it until that opens.
        const visible = new Set<Element>();
        const observer = new IntersectionObserver(
          (entries) => {
            for (const { target, intersectionRatio } of entries) {
              if (intersectionRatio > 0) visible.add(target);
              else visible.delete(target);
            }
          },
          { threshold: [0, 0.001] },
        );
        for (const img of document.images) observer.observe(img);
        const imagesReady = () =>
          [...visible].every((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0);

        let last = read();
        let since = performance.now();
        const tick = () => {
          const now = read();
          if (now !== last) {
            last = now;
            since = performance.now();
          }
          if (performance.now() - since >= 600 && imagesReady()) {
            observer.disconnect();
            resolve();
          } else requestAnimationFrame(tick);
        };
        tick();
      }),
  );
}

/** Scroll so a pinned section is at `progress` (0–1) of its travel, then settle. */
async function scrollTo(page: Page, selector: string, progress: number) {
  await page.locator(selector).evaluate((el, p) => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.round(top + ((el as HTMLElement).offsetHeight - window.innerHeight) * p));
  }, progress);
  await settle(page);
}

test.describe("with motion", { tag: "@motion" }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    // Must be gone, not just invisible: on phones the label is always hidden,
    // so a visibility check would pass while frames are still loading.
    await expect(page.locator(HERO).getByText(/^brewing/)).toHaveCount(0, { timeout: 60_000 });
    await settle(page);
  });

  test("AC-1.2 hero film looks the same", async ({ page }) => {
    // Never at or after 0.80: the WebGL liquid there is animated by time.
    for (const progress of [0, 0.3, 0.6]) {
      await scrollTo(page, HERO, progress);
      await expect(page).toHaveScreenshot(`hero-${progress * 100}.png`);
    }
  });

  test("AC-1.2 Pour Edit looks the same", async ({ page }) => {
    for (const progress of [0, 0.5, 1]) {
      await scrollTo(page, POUR_PIN, progress);
      await expect(page).toHaveScreenshot(`pour-${progress * 100}.png`);
    }
  });

  test("AC-1.2 Pressed looks the same", async ({ page }) => {
    await scrollTo(page, PRESS_PIN, 0.35); // the emblem lands at about 0.41
    await expect(page).toHaveScreenshot("press-before-impact.png");
    await scrollTo(page, PRESS_PIN, 1);
    await expect(page).toHaveScreenshot("press-after-reveal.png");
  });

  test("AC-1.2 hero canvas is labelled and its frames follow the scroll", async ({ page }) => {
    await expect(page.locator(HERO).getByRole("img", { name: /Cream folding into coffee/ })).toBeVisible();
    await expect(heroCounter(page)).toHaveText("001");

    const frames: number[] = [];
    for (const progress of [0, 0.2, 0.4, 0.6]) {
      await scrollTo(page, HERO, progress);
      frames.push(Number(await heroCounter(page).textContent()));
    }
    expect(frames, "each stop shows a later frame").toEqual([...new Set(frames)].sort((a, b) => a - b));
  });

  test("AC-1.2 Pour Edit story list follows the cards", async ({ page }) => {
    for (const [progress, story] of [[0, /^01/], [0.5, /^0[23]/], [1, /^04/]] as const) {
      await scrollTo(page, POUR_PIN, progress);
      await expect(activeStory(page)).toHaveCount(1);
      await expect(activeStory(page)).toHaveText(story);
    }
  });

  test("AC-1.2 Pressed numbers count up to 18, 9 and 28", async ({ page }) => {
    // The server renders the final numbers, so first prove they really count.
    await scrollTo(page, PRESS_PIN, 0.77);
    expect(Number(await pressStats(page).first().textContent())).toBeLessThan(18);
    await scrollTo(page, PRESS_PIN, 1);
    await expect(pressStats(page)).toHaveText(["18", "9", "28"]);
  });

  test("AC-1.2 wording is unchanged", async ({ page }) => {
    // Exact, because a changed word can stay under the 1% screenshot limit. No
    // command rewrites copy.txt, so changing the wording is always a manual edit.
    // The hero reads only its chapters: the frame counter beside them changes.
    const lines = await page.locator("#top [data-chapter], #pour, #press").evaluateAll((sections) =>
      sections.flatMap((section) => {
        const texts = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
        const found = [`[${section.id || section.getAttribute("data-chapter")}]`];
        while (texts.nextNode()) if (texts.currentNode.nodeValue?.trim()) found.push(texts.currentNode.nodeValue.trim());
        return found;
      }),
    );
    const approved = readFileSync(join(test.info().project.testDir, "__snapshots__/copy.txt"), "utf8");
    expect(lines).toEqual(approved.trimEnd().split(/\r?\n/));
  });

  test("AC-1.2 section order and anchors", async ({ page }) => {
    const sections = await page.locator("main > section").evaluateAll((els) => els.map((el) => el.id));
    expect(sections.slice(0, 3)).toEqual(["top", "pour", "press"]);

    for (const id of ["pour", "press", "menu", "visit"]) await expect(page.locator(`#${id}`)).toHaveCount(1);
    const broken = await page
      .locator("a[href^='#']")
      .evaluateAll((links) => links.map((a) => a.getAttribute("href")!).filter((href) => !document.querySelector(href)));
    expect(broken, "links pointing at a missing section").toEqual([]);
  });
});

test.describe("with reduced motion", { tag: "@reduced" }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    await settle(page);
  });

  test("AC-1.2 sections are static and look the same", async ({ page }) => {
    await expect(page.locator(`${HERO} canvas`)).toHaveCount(0);
    for (const [name, selector] of [["hero", HERO], ["pour", POUR_PIN], ["press", PRESS_PIN]]) {
      await scrollTo(page, selector, 0);
      await expect(page).toHaveScreenshot(`${name}.png`);
    }
    await expect(pressStats(page)).toHaveText(["18", "9", "28"]);
  });
});
