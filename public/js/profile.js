/**
 * profile.js — RK Grocery Mart
 * User profile + saved addresses (Supabase)
 * ─────────────────────────────────────────────────────────────
 * Public API (window.RKProfile):
 *   loadProfile(userId)        → profile object | null
 *   updateProfile(userId, data)
 *   loadAddresses(userId)      → [address]
 *   saveAddress(userId, addr)  → saved address
 *   deleteAddress(userId, id)
 *   setDefaultAddress(userId, id)
 * ─────────────────────────────────────────────────────────────
 */
(function () {
  'use strict';

  const getDB = () => window.sb;

  /* ══════════════════════════════════════════════════════════
     PROFILE
  ══════════════════════════════════════════════════════════ */

  /**
   * Load or auto-create a profile row.
   * Called after login / session restore.
   */
  async function loadProfile(userId) {
    if (!userId) return null;

    const { data, error } = await getDB()
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (error && error.code === 'PGRST116') {
      // Row doesn't exist yet — create it
      return await _createProfile(userId);
    }
    if (error) {
      console.error('[RKProfile] loadProfile:', error.message);
      return null;
    }
    return data;
  }

  async function _createProfile(userId) {
    const { data: authData } = await getDB().auth.getUser();
    const meta = authData?.user?.user_metadata || {};
    const email = authData?.user?.email || '';

    const newProfile = {
      id: userId,
      name: meta.name || email.split('@')[0] || 'User',
      email,
      phone: meta.phone || '',
      avatar_url: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await getDB()
      .from('profiles')
      .insert(newProfile)
      .select()
      .single();

    if (error) {
      console.error('[RKProfile] _createProfile:', error.message);
      // Don't pretend this saved — return null so callers know to fall back
      // gracefully instead of treating an unsaved object as persisted truth.
      return null;
    }
    return data;
  }

  /**
   * Update profile fields.
   * @param {string} userId
   * @param {{ name?, phone?, avatar_url? }} data
   */
  async function updateProfile(userId, data) {
    if (!userId) return null;

    const payload = { ...data, updated_at: new Date().toISOString() };
    const { data: updated, error } = await getDB()
      .from('profiles')
      .update(payload)
      .eq('id', userId)
      .select()
      .single();

    if (error) { console.error('[RKProfile] updateProfile:', error.message); return null; }
    return updated;
  }

  /* ══════════════════════════════════════════════════════════
     ADDRESSES
  ══════════════════════════════════════════════════════════ */

  /** Load all saved addresses for user */
  async function loadAddresses(userId) {
    if (!userId) return [];

    const { data, error } = await getDB()
      .from('addresses')
      .select('*')
      .eq('user_id', userId)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: false });

    // Error par [] nahi, null: khaali list ka matlab "koi address nahi"
    // hota hai — network fail par wahi jhootha empty dikhta tha. Caller
    // null ko load-fail samjhe (checkout pehle se null-safe hai).
    if (error) { console.error('[RKProfile] loadAddresses:', error.message); return null; }
    return data || [];
  }

  /**
   * Save a new address or update existing.
   * @param {string} userId
   * @param {{ id?, label, line1, line2?, city, pincode, is_default? }} addr
   */
  async function saveAddress(userId, addr) {
    if (!userId) return null;

    const payload = {
      user_id: userId,
      label: addr.label || 'Home',
      line1: addr.line1 || '',
      line2: addr.line2 || '',
      city: addr.city || '',
      pincode: addr.pincode || '',
      is_default: addr.is_default || false,
      updated_at: new Date().toISOString(),
    };

    let result;
    if (addr.id) {
      // Update
      const { data, error } = await getDB()
        .from('addresses')
        .update(payload)
        .eq('id', addr.id)
        .eq('user_id', userId)
        .select()
        .single();
      if (error) { console.error('[RKProfile] saveAddress (update):', error.message); return null; }
      result = data;
    } else {
      // Insert
      const { data, error } = await getDB()
        .from('addresses')
        .insert({ ...payload, created_at: new Date().toISOString() })
        .select()
        .single();
      if (error) { console.error('[RKProfile] saveAddress (insert):', error.message); return null; }
      result = data;
    }

    // Only unset other addresses' default flag AFTER the new/edited one is
    // confirmed saved — avoids ending up with zero default addresses if this
    // step fails partway through. Error pehle check hi nahi hota tha: unset
    // fail ho to do DEFAULT badge reh jaate the aur pata bhi nahi chalta tha.
    // Ek retry transient fail ke liye; phir bhi fail ho to saved address
    // wapas karo (wo sach mein save hai — null dene par caller dobara save
    // karke duplicate address bana deta), sirf log karo.
    if (addr.is_default && result) {
      const unsetOthers = () => getDB()
        .from('addresses')
        .update({ is_default: false })
        .eq('user_id', userId)
        .neq('id', result.id);
      let { error: unsetErr } = await unsetOthers();
      if (unsetErr) ({ error: unsetErr } = await unsetOthers());
      if (unsetErr) console.error('[RKProfile] saveAddress (unset others):', unsetErr.message);
    }

    return result;
  }

  /** Delete an address. If the deleted address was the default, auto-promote
   *  another saved address (most recently created) to default so the
   *  account never ends up with zero default addresses. */
  async function deleteAddress(userId, addressId) {
    if (!userId || !addressId) return false;

    // .select() zaroori: bina iske 0-row delete (address doosri tab se pehle
    // hi delete ho chuka ho) bhi error=null deta tha aur caller ko jhootha
    // "delete ho gaya" success milta tha. Deleted row ka is_default bhi
    // yahin se milta hai — alag pre-select ki race bhi khatm.
    const { data: deleted, error } = await getDB()
      .from('addresses')
      .delete()
      .eq('id', addressId)
      .eq('user_id', userId)
      .select('is_default');

    if (error) { console.error('[RKProfile] deleteAddress:', error.message); return false; }
    if (!deleted || !deleted.length) return false;

    if (deleted[0].is_default) {
      const { data: remaining, error: remErr } = await getDB()
        .from('addresses')
        .select('id')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1);

      if (remErr) {
        // Delete sach mein ho gaya hai, isliye true hi wapas karo — false
        // dene par caller "delete nahi hua" bolega jabki address gaya.
        console.error('[RKProfile] deleteAddress (remaining):', remErr.message);
      } else if (remaining && remaining.length) {
        const { error: promoteErr } = await getDB()
          .from('addresses')
          .update({ is_default: true, updated_at: new Date().toISOString() })
          .eq('id', remaining[0].id)
          .eq('user_id', userId);
        if (promoteErr) console.error('[RKProfile] deleteAddress (promote):', promoteErr.message);
      }
    }
    return true;
  }

  /** Mark an address as default. Returns true/false so the caller can
   *  show an honest success/failure message. New default is set FIRST,
   *  others unset after — the old order (unset all, then set) left zero
   *  default addresses if the second update failed. */
  async function setDefaultAddress(userId, addressId) {
    if (!userId || !addressId) return false;
    // .select() zaroori: purani screen ka stale id (address doosri tab se
    // delete ho chuka) 0 row update karta tha, error=null aata tha, phir
    // neeche wala unset asal default ko bhi hata deta tha — zero default
    // reh jaata tha aur success toast bhi aata tha. 0 row par yahin ruko.
    const { data: updated, error } = await getDB()
      .from('addresses')
      .update({ is_default: true, updated_at: new Date().toISOString() })
      .eq('id', addressId)
      .eq('user_id', userId)
      .select('id');
    if (error) { console.error('[RKProfile] setDefaultAddress:', error.message); return false; }
    if (!updated || !updated.length) return false;
    const { error: unsetErr } = await getDB()
      .from('addresses')
      .update({ is_default: false })
      .eq('user_id', userId)
      .neq('id', addressId);
    if (unsetErr) { console.error('[RKProfile] setDefaultAddress (unset others):', unsetErr.message); return false; }
    return true;
  }

  /* ══════════════════════════════════════════════════════════
     EXPOSE
  ══════════════════════════════════════════════════════════ */
  window.RKProfile = {
    loadProfile,
    updateProfile,
    loadAddresses,
    saveAddress,
    deleteAddress,
    setDefaultAddress,
  };

})();
