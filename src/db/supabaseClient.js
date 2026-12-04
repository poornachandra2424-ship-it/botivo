import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://rknqxpdhleeniukcihco.supabase.co';
const SUPABASE_KEY = 'sb_publishable_l6YDkMHMqP7GkcIZvSRxiA_2fbxOcs9';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  }
});

export const isSupabaseConfigured = true;

function withTimeout(promise, ms = 6500, label = 'Supabase request') {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

function normalizeUsername(username) {
  return String(username || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Cloud Operator Authentication
 */
export async function supabaseAuthLogin(username, password) {
  try {
    const cleanUser = normalizeUsername(username);
    const rawLower = String(username || '').trim().toLowerCase();
    const cleanPass = String(password || '').trim();

    let { data, error } = await withTimeout(
      supabase
        .from('botivo_auth')
        .select('username, password')
        .eq('username', cleanUser)
        .maybeSingle(),
      7000,
      'Cloud auth login'
    );

    // Fallback in case account was saved with uncollapsed spaces or uppercase
    if (!error && !data && rawLower !== cleanUser) {
      const retry = await withTimeout(
        supabase
          .from('botivo_auth')
          .select('username, password')
          .eq('username', rawLower)
          .maybeSingle(),
        5000,
        'Cloud auth login fallback'
      );
      data = retry.data;
      error = retry.error;
    }

    if (!error && !data) {
      const escaped = cleanUser.replace(/[%_]/g, '\\$&');
      const ilikeRes = await withTimeout(
        supabase
          .from('botivo_auth')
          .select('username, password')
          .ilike('username', escaped)
          .limit(5),
        5000,
        'Cloud auth case lookup'
      );
      if (!ilikeRes.error && Array.isArray(ilikeRes.data)) {
        data = ilikeRes.data.find(row => normalizeUsername(row.username) === cleanUser) || null;
      }
    }

    if (error) {
      console.warn('Supabase auth query error:', error);
      return { success: false, networkError: true, error: error.message };
    }

    if (!data) {
      return { success: false, notFound: true, error: 'Operator account does not exist in cloud.' };
    }

    if (data.password === password || String(data.password || '').trim() === cleanPass) {
      return { success: true, username: String(data.username).trim().toLowerCase() };
    }
    return { success: false, wrongPassword: true, error: 'Incorrect password.' };
  } catch (err) {
    console.error('Supabase login exception:', err);
    return { success: false, networkError: true, error: err.message || 'Network timeout' };
  }
}

export async function supabaseAuthRegister(username, password) {
  try {
    const cleanUser = normalizeUsername(username);
    const cleanPass = String(password || '').trim();
    if (!cleanUser || !cleanPass) {
      return { success: false, error: 'Username and password are required.' };
    }

    const { error } = await withTimeout(
      supabase
        .from('botivo_auth')
        .upsert({
          username: cleanUser,
          password: cleanPass,
          created_at: new Date().toISOString()
        }, { onConflict: 'username' })
        .select(),
      7000,
      'Cloud auth register'
    );

    if (error) {
      console.error('Supabase auth register error:', error);
      return { success: false, error: error.message };
    }
    return { success: true, username: cleanUser };
  } catch (err) {
    console.error('Supabase register exception:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Fetch all records for a specific table for a given username
 */
export async function supabaseFetchTable(username, tableName) {
  try {
    const cleanUser = normalizeUsername(username);
    const { data, error } = await withTimeout(
      supabase
        .from('botivo_records')
        .select('record_id, data, updated_at')
        .eq('username', cleanUser)
        .eq('table_name', tableName),
      8000,
      `Cloud fetch ${tableName}`
    );

    if (error) {
      console.warn(`Supabase fetch error for ${tableName}:`, error);
      return null;
    }

    return (data || []).map(row => (
      row.data && typeof row.data === 'object'
        ? { ...row.data, updated_at: row.data.updated_at || row.updated_at }
        : row.data
    ));
  } catch (err) {
    console.error(`Supabase fetch error for ${tableName}:`, err);
    return null;
  }
}

/**
 * Upsert a single record into Supabase
 */
export async function supabaseUpsertRecord(username, tableName, recordId, rowData) {
  try {
    const cleanUser = normalizeUsername(username);
    const primaryKeyId = `${cleanUser}__${tableName}__${recordId}`;
    const updatedAt = rowData?.updated_at || new Date().toISOString();

    const { error } = await withTimeout(
      supabase
        .from('botivo_records')
        .upsert({
          id: primaryKeyId,
          username: cleanUser,
          table_name: tableName,
          record_id: String(recordId),
          data: rowData,
          updated_at: updatedAt
        }, { onConflict: 'id' }),
      6500,
      `Cloud upsert ${tableName}/${recordId}`
    );

    if (error) {
      console.warn(`Supabase upsert error (${tableName}/${recordId}):`, error);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`Supabase upsert exception (${tableName}/${recordId}):`, err);
    return false;
  }
}

/**
 * Batch upsert multiple records into Supabase in small chunks with per-item fallback
 */
export async function supabaseBatchUpsertRecords(username, itemsList = []) {
  if (!itemsList || itemsList.length === 0) return true;
  try {
    const cleanUser = normalizeUsername(username);
    const now = new Date().toISOString();
    const payload = itemsList.map(({ tableName, recordId, data }) => ({
      id: `${cleanUser}__${tableName}__${recordId}`,
      username: cleanUser,
      table_name: tableName,
      record_id: String(recordId),
      data,
      updated_at: data?.updated_at || now
    }));

    let allOk = true;
    const chunkSize = 10;
    for (let i = 0; i < payload.length; i += chunkSize) {
      const chunk = payload.slice(i, i + chunkSize);
      const rawChunk = itemsList.slice(i, i + chunkSize);
      try {
        const { error } = await withTimeout(
          supabase.from('botivo_records').upsert(chunk, { onConflict: 'id' }),
          10000,
          'Cloud batch upsert'
        );
        if (error) {
          throw error;
        }
      } catch (chunkErr) {
        console.warn('Chunk batch upsert failed, falling back per item:', chunkErr);
        for (const item of rawChunk) {
          const singleOk = await supabaseUpsertRecord(cleanUser, item.tableName, item.recordId, item.data);
          if (!singleOk) allOk = false;
        }
      }
    }
    return allOk;
  } catch (err) {
    console.error('Supabase batch upsert exception:', err);
    return false;
  }
}

/**
 * Delete a single record from Supabase and record a tombstone so other devices don't resurrect it
 */
export async function supabaseDeleteRecord(username, tableName, recordId, deletedAt = new Date().toISOString()) {
  try {
    const cleanUser = normalizeUsername(username);
    const primaryKeyId = `${cleanUser}__${tableName}__${recordId}`;

    const { error } = await withTimeout(
      supabase
        .from('botivo_records')
        .delete()
        .eq('id', primaryKeyId),
      6500,
      `Cloud delete ${tableName}/${recordId}`
    );

    // Record lightweight deletion tombstone in botivo_records so offline devices remove stale copies on sync
    const tombstoneKey = `${cleanUser}____deleted____${tableName}__${recordId}`;
    await withTimeout(
      supabase
        .from('botivo_records')
        .upsert({
          id: tombstoneKey,
          username: cleanUser,
          table_name: '__deleted__',
          record_id: `${tableName}__${recordId}`,
          data: { table: tableName, id: String(recordId), deleted_at: deletedAt },
          updated_at: deletedAt
        }, { onConflict: 'id' }),
      5000,
      'Cloud delete tombstone'
    ).catch(() => {});

    if (error) {
      console.warn(`Supabase delete error (${tableName}/${recordId}):`, error);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`Supabase delete exception (${tableName}/${recordId}):`, err);
    return false;
  }
}

/**
 * Download all records and deletion tombstones for a user with pagination
 */
export async function supabaseDownloadUserSnapshot(username) {
  try {
    const cleanUser = normalizeUsername(username);
    if (!cleanUser) return null;

    const allRows = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await withTimeout(
        supabase
          .from('botivo_records')
          .select('table_name, record_id, data, updated_at')
          .eq('username', cleanUser)
          .range(from, from + pageSize - 1),
        10000,
        'Cloud full download'
      );

      if (error) {
        console.warn('Supabase full download error:', error);
        return null;
      }

      const rows = data || [];
      allRows.push(...rows);
      if (rows.length < pageSize) break;
    }

    const tables = {};
    const tombstones = [];

    for (const row of allRows) {
      if (row.table_name === '__deleted__') {
        if (row.data && row.data.table && row.data.id) {
          tombstones.push({
            table: row.data.table,
            id: String(row.data.id),
            deleted_at: row.data.deleted_at || row.updated_at
          });
        }
        continue;
      }

      if (!tables[row.table_name]) {
        tables[row.table_name] = [];
      }
      const item = row.data && typeof row.data === 'object'
        ? { ...row.data, updated_at: row.data.updated_at || row.updated_at }
        : row.data;
      tables[row.table_name].push(item);
    }

    return { tables, tombstones };
  } catch (err) {
    console.error('Supabase full download exception:', err);
    return null;
  }
}

/**
 * Backwards-compatible helper returning grouped table rows only
 */
export async function supabaseDownloadAllUserData(username) {
  const snapshot = await supabaseDownloadUserSnapshot(username);
  return snapshot ? snapshot.tables : null;
}
