#!/usr/bin/env node

const workerUrl = (process.env.WORKER_URL || '').trim().replace(/\/+$/, '');
const appSecret = (process.env.APP_SECRET || '').trim();
const runScheduled = process.argv.includes('--scheduled');

if (!workerUrl || !appSecret) {
  console.error('❌ Missing required environment variables: WORKER_URL and APP_SECRET');
  process.exit(1);
}

function authHeaders(hasBody = false) {
  return hasBody
    ? {
        Authorization: `Bearer ${appSecret}`,
        'Content-Type': 'application/json',
      }
    : {
        Authorization: `Bearer ${appSecret}`,
      };
}

async function fetchJson(path, options = {}) {
  const res = await fetch(`${workerUrl}${path}`, options);
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, ok: res.ok, data };
}

async function main() {
  console.log(`🔍 Checking Worker at ${workerUrl} ...`);

  const statusRes = await fetchJson('/api/status', { headers: authHeaders(false) });
  if (!statusRes.ok || !statusRes.data?.ok) {
    console.error(`❌ GET /api/status failed (HTTP ${statusRes.status}):`, statusRes.data);
    process.exit(1);
  }

  const st = statusRes.data;
  console.log(`✅ Worker reachable & APP_SECRET valid`);
  console.log(
    `${st.bot?.ok ? '✅' : '❌'} Bot getMe: ${st.bot?.accountName ?? st.bot?.error ?? 'unknown'}`
  );
  console.log(
    `${st.webhook?.matchesWorker ? '✅' : '❌'} Webhook: ${st.webhook?.url ?? 'not configured'}`
  );
  console.log(
    `${st.linked?.ok ? '✅' : '❌'} Linked Zalo: ${
      st.linked?.ok ? `${st.linked.displayName ?? 'User'} (${st.linked.chatId})` : 'not linked'
    }`
  );
  console.log(
    `ℹ️  Pending alerts: ${st.pending ?? 0}, Failed alerts: ${st.failedCount ?? 0}, Last cron: ${
      st.lastCronAt ?? 'never'
    }`
  );

  if (!st.bot?.ok || !st.linked?.ok) {
    console.error('❌ Bot token invalid or Zalo account not linked yet. Stopping smoke test.');
    process.exit(1);
  }

  const testRes = await fetchJson('/api/test', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({}),
  });
  if (!testRes.ok || !testRes.data?.ok) {
    console.error(`❌ POST /api/test failed:`, testRes.data);
    process.exit(1);
  }
  console.log(`✅ POST /api/test sent at ${testRes.data.sentAt}`);

  if (runScheduled) {
    const schedRes = await fetchJson('/api/test-scheduled', {
      method: 'POST',
      headers: authHeaders(false),
    });
    if (!schedRes.ok || !schedRes.data?.ok) {
      console.error('❌ POST /api/test-scheduled failed:', schedRes.data);
      process.exit(1);
    }
    const scheduledAt = schedRes.data.sentAt || new Date().toISOString();
    console.log(
      `⏳ Scheduled test reminder ${schedRes.data.id} (dueAt ${schedRes.data.dueAt}). Polling up to 190s...`
    );

    const deadline = Date.now() + 190_000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      const poll = await fetchJson('/api/status', { headers: authHeaders(false) });
      const lastSend = poll.data?.lastSend;
      if (lastSend?.at && lastSend.at >= schedRes.data.dueAt && lastSend.ok) {
        console.log(`✅ Cron delivered scheduled test reminder at ${lastSend.at}`);
        return;
      }
      if (lastSend?.at && lastSend.at > scheduledAt && !lastSend.ok) {
        console.error(`❌ Cron attempted delivery but failed: ${lastSend.error}`);
        process.exit(1);
      }
    }
    console.error('❌ Timed out waiting for cron to deliver scheduled test reminder');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('❌ Smoke script error:', err);
  process.exit(1);
});
