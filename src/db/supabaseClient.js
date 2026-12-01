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

/**
 * Cloud Operator Authentication
 */
export async function supabaseAuthLogin(username, password) {
  try {
    const cleanUser = username.trim().toLowerCase();
    const { data, error } = await supabase
      .from('botivo_auth')
      .select('username, password')
      .eq('username', cleanUser)
      .maybeSingle();

    if (error) {
      console.warn("Supabase auth query error:", error);
      return { success: false, error: error.message };
    }

    if (!data) {
      return { success: false, notFound: true, error: "Operator account does not exist." };
    }

    if (data.password === password) {
      return { success: true, username: cleanUser };
    } else {
      return { success: false, error: "Incorrect password." };
    }
  } catch (err) {
    console.error("Supabase login exception:", err);
    return { success: false, error: err.message };
  }
}

export async function supabaseAuthRegister(username, password) {
  try {
    const cleanUser = username.trim().toLowerCase();
    const { data, error } = await supabase
      .from('botivo_auth')
      .upsert({
        username: cleanUser,
        password: password,
        created_at: new Date().toISOString()
      }, { onConflict: 'username' })
      .select();

    if (error) {
      console.error("Supabase auth register error:", error);
      return { success: false, error: error.message };
    }
    return { success: true, username: cleanUser };
  } catch (err) {
    console.error("Supabase register exception:", err);
    return { success: false, error: err.message };
  }
}

/**
 * Fetch all records for a specific table for a given username
 */
export async function supabaseFetchTable(username, tableName) {
  try {
    const cleanUser = username.trim().toLowerCase();
    const { data, error } = await supabase
      .from('botivo_records')
      .select('record_id, data')
      .eq('username', cleanUser)
      .eq('table_name', tableName);

    if (error) {
      console.warn(`Supabase fetch error for ${tableName}:`, error);
      return null;
    }

    return (data || []).map(row => row.data);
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
    const cleanUser = username.trim().toLowerCase();
    const primaryKeyId = `${cleanUser}__${tableName}__${recordId}`;
    
    const { error } = await supabase
      .from('botivo_records')
      .upsert({
        id: primaryKeyId,
        username: cleanUser,
        table_name: tableName,
        record_id: String(recordId),
        data: rowData,
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });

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
 * Batch upsert multiple records into Supabase in minimal HTTP calls
 */
export async function supabaseBatchUpsertRecords(username, itemsList = []) {
  if (!itemsList || itemsList.length === 0) return true;
  try {
    const cleanUser = username.trim().toLowerCase();
    const now = new Date().toISOString();
    const payload = itemsList.map(({ tableName, recordId, data }) => ({
      id: `${cleanUser}__${tableName}__${recordId}`,
      username: cleanUser,
      table_name: tableName,
      record_id: String(recordId),
      data,
      updated_at: now
    }));

    const chunkSize = 10;
    for (let i = 0; i < payload.length; i += chunkSize) {
      const chunk = payload.slice(i, i + chunkSize);
      const { error } = await supabase
        .from('botivo_records')
        .upsert(chunk, { onConflict: 'id' });
      if (error) {
        console.warn('Supabase batch chunk upsert error, retrying individually:', error);
        for (const single of chunk) {
          await supabase.from('botivo_records').upsert(single, { onConflict: 'id' });
        }
      }
    }
    return true;
  } catch (err) {
    console.error('Supabase batch upsert exception:', err);
    return false;
  }
}

/**
 * Delete a single record from Supabase
 */
export async function supabaseDeleteRecord(username, tableName, recordId) {
  try {
    const cleanUser = username.trim().toLowerCase();
    const primaryKeyId = `${cleanUser}__${tableName}__${recordId}`;

    const { error } = await supabase
      .from('botivo_records')
      .delete()
      .eq('id', primaryKeyId);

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
 * Sync entire cloud state to local storage for a user upon login
 */
export async function supabaseDownloadAllUserData(username) {
  try {
    const cleanUser = username.trim().toLowerCase();
    const { data, error } = await supabase
      .from('botivo_records')
      .select('table_name, record_id, data')
      .eq('username', cleanUser);

    if (error) {
      console.warn("Supabase full download error:", error);
      return null;
    }

    const grouped = {};
    (data || []).forEach(row => {
      if (!grouped[row.table_name]) {
        grouped[row.table_name] = [];
      }
      grouped[row.table_name].push(row.data);
    });

    return grouped;
  } catch (err) {
    console.error("Supabase full download exception:", err);
    return null;
  }
}
