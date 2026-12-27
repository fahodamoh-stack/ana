'use strict';

// Coins live in coins{guildId:{userId:amount}} and are never negative.
// Non-negative safe integer; NaN and Infinity never reach the database.
function toAmount(value) {
  const n = Math.floor(Number(value));
  if (!(n > 0)) return 0;
  return Math.min(n, Number.MAX_SAFE_INTEGER);
}

class Coins {
  constructor(store) {
    this.store = store;
  }

  balance(guildId, userId) {
    const v = Number(this.store.getPath(`coins.${guildId}.${userId}`, 0));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }

  set(guildId, userId, amount) {
    const v = toAmount(amount);
    this.store.setPath(`coins.${guildId}.${userId}`, v);
    return v;
  }

  add(guildId, userId, amount) {
    const n = toAmount(amount);
    return this.set(guildId, userId, this.balance(guildId, userId) + n);
  }

  // Removes up to `amount` (clamped at zero). Returns {removed, balance}.
  remove(guildId, userId, amount) {
    const n = toAmount(amount);
    const before = this.balance(guildId, userId);
    const removed = Math.min(before, n);
    return { removed, balance: this.set(guildId, userId, before - removed) };
  }

  // Atomic spend: false when the balance is not enough.
  spend(guildId, userId, amount) {
    const n = toAmount(amount);
    if (!n || this.balance(guildId, userId) < n) return false;
    this.set(guildId, userId, this.balance(guildId, userId) - n);
    return true;
  }

  transfer(guildId, fromId, toId, amount) {
    const n = toAmount(amount);
    if (!n) return { ok: false, reason: 'invalid_amount' };
    if (String(fromId) === String(toId)) return { ok: false, reason: 'self_transfer' };
    const fromBal = this.balance(guildId, fromId);
    if (fromBal < n) return { ok: false, reason: 'insufficient', balance: fromBal };
    if (!Number.isSafeInteger(this.balance(guildId, toId) + n)) return { ok: false, reason: 'invalid_amount' };
    this.set(guildId, fromId, fromBal - n);
    const toBal = this.balance(guildId, toId);
    this.set(guildId, toId, toBal + n);
    return { ok: true, amount: n, fromBalance: fromBal - n, toBalance: toBal + n };
  }
}

module.exports = { Coins };
