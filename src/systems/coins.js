'use strict';

// Coins live in coins{guildId:{userId:amount}} and are never negative.
class Coins {
  constructor(store) {
    this.store = store;
  }

  balance(guildId, userId) {
    const v = Number(this.store.getPath(`coins.${guildId}.${userId}`, 0));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }

  set(guildId, userId, amount) {
    const v = Math.max(0, Math.floor(Number(amount) || 0));
    this.store.setPath(`coins.${guildId}.${userId}`, v);
    return v;
  }

  add(guildId, userId, amount) {
    const n = Math.max(0, Math.floor(Number(amount) || 0));
    return this.set(guildId, userId, this.balance(guildId, userId) + n);
  }

  // Removes up to `amount` (clamped at zero). Returns {removed, balance}.
  remove(guildId, userId, amount) {
    const n = Math.max(0, Math.floor(Number(amount) || 0));
    const before = this.balance(guildId, userId);
    const removed = Math.min(before, n);
    return { removed, balance: this.set(guildId, userId, before - removed) };
  }

  // Atomic spend: false when the balance is not enough.
  spend(guildId, userId, amount) {
    const n = Math.max(0, Math.floor(Number(amount) || 0));
    if (this.balance(guildId, userId) < n) return false;
    this.set(guildId, userId, this.balance(guildId, userId) - n);
    return true;
  }

  transfer(guildId, fromId, toId, amount) {
    const n = Math.max(0, Math.floor(Number(amount) || 0));
    if (!n) return { ok: false, reason: 'invalid_amount' };
    if (String(fromId) === String(toId)) return { ok: false, reason: 'self_transfer' };
    const fromBal = this.balance(guildId, fromId);
    if (fromBal < n) return { ok: false, reason: 'insufficient', balance: fromBal };
    this.set(guildId, fromId, fromBal - n);
    const toBal = this.balance(guildId, toId);
    this.set(guildId, toId, toBal + n);
    return { ok: true, amount: n, fromBalance: fromBal - n, toBalance: toBal + n };
  }
}

module.exports = { Coins };
