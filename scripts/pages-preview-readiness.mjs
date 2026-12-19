export async function waitForPagesPreview(page, url, {
  attempts = 12,
  intervalMs = 5000,
  requiredConsecutiveSuccesses = 2,
  navigationTimeoutMs = 10000,
  onAttempt = () => {}
} = {}) {
  if (!page || typeof page.goto !== "function") {
    throw new TypeError("A Playwright page is required.");
  }
  if (typeof url !== "string" || !url.startsWith("https://")) {
    throw new TypeError("A valid HTTPS Pages Preview URL is required.");
  }
  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new RangeError("attempts must be a positive integer.");
  }
  if (!Number.isInteger(requiredConsecutiveSuccesses) || requiredConsecutiveSuccesses < 1) {
    throw new RangeError("requiredConsecutiveSuccesses must be a positive integer.");
  }

  let consecutiveReady = 0;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let response = null;
    try {
      response = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: navigationTimeoutMs
      });
    } catch {
      response = null;
    }

    const safeCount = async locator => {
      try {
        return await locator.count();
      } catch {
        return 0;
      }
    };
    const safeEvaluate = async expression => {
      try {
        return await page.evaluate(expression);
      } catch {
        return false;
      }
    };
    const [placeholderCount, entryCount, studioCount, studioLoaded] = await Promise.all([
      safeCount(page.getByRole("heading", { name: "Nothing is here yet" })),
      safeCount(page.locator("#wb-open")),
      safeCount(page.locator('script[src*="studio.js"]')),
      safeEvaluate(() => window.__omStudio === true)
    ]);
    const status = response && typeof response.status === "function"
      ? response.status()
      : null;
    const ready = status === 200
      && placeholderCount === 0
      && entryCount > 0
      && studioCount > 0
      && studioLoaded;

    consecutiveReady = ready ? consecutiveReady + 1 : 0;
    onAttempt({ attempt, status, placeholderCount, entryCount, studioCount, studioLoaded, ready });

    if (consecutiveReady >= requiredConsecutiveSuccesses) {
      return { ready: true, attempts: attempt };
    }
    if (attempt < attempts) {
      await page.waitForTimeout(intervalMs);
    }
  }

  return { ready: false, attempts };
}
