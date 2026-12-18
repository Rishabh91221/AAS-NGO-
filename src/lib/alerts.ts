// Operational alerts. Every failure is logged. If ALERT_WEBHOOK_URL is set (for example a Slack or Teams incoming
// webhook), a short message is also posted there. An alert never throws: a broken alert channel must not hide
// or cause the original failure.
export async function alert(env: { ALERT_WEBHOOK_URL?: string }, title: string, detail: unknown): Promise<void> {
  const text = `[AAS] ${title}: ${detail instanceof Error ? detail.message : String(detail)}`.slice(0, 1000);
  console.error(text);
  if (!env.ALERT_WEBHOOK_URL) return;
  try {
    await fetch(env.ALERT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
  } catch (err) {
    console.error('alert delivery failed', err);
  }
}
