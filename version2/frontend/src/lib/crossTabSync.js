/**
 * lib/crossTabSync.js — cross-tab state sync for the chat store.
 *
 * Uses BroadcastChannel so two open tabs of the app stay in sync:
 * when tab A appends a message / creates / deletes a conversation,
 * tab B (same origin) applies the same change without a reload.
 *
 * Loop safety: every message carries the sender's tabId; receivers
 * ignore their own messages, and chatStore suppresses re-broadcast
 * while applying a remote update (see chatStore.jsx `applyingRemote`).
 */

const CHANNEL_NAME = 'signal-chat-v1';

const tabId = `tab_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;

let channel = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(CHANNEL_NAME);
  }
} catch {
  channel = null; // BroadcastChannel unavailable (SSR, old browser) — sync disabled
}

export const CROSS_TAB_ENABLED = !!channel;
export const getTabId = () => tabId;

/** Broadcast a typed message to all other tabs. */
export function broadcast(type, payload) {
  if (!channel) return;
  try {
    channel.postMessage({ type, payload, sender: tabId, ts: Date.now() });
  } catch {
    // payload not structured-cloneable — drop silently
  }
}

/**
 * Subscribe to messages from other tabs.
 * handler receives { type, payload, sender, ts }.
 * Returns an unsubscribe function.
 */
export function onCrossTabMessage(handler) {
  if (!channel) return () => {};
  const fn = (event) => {
    const data = event?.data;
    if (!data || typeof data !== 'object') return;
    if (data.sender === tabId) return; // ignore our own echo
    handler(data);
  };
  channel.addEventListener('message', fn);
  return () => channel.removeEventListener('message', fn);
}
