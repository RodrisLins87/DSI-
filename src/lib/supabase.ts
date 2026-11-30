import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL as string;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
    console.warn(
        '[supabase] EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY não definidas. ' +
            'Crie o arquivo .env (veja .env.example) e reinicie com: npx expo start -c'
    );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
    },
});

export const BUCKET_LAUDOS = 'laudos';

export const VALIDADE_URL_SEGUNDOS = 60 * 60;

export function nomeSeguro(nome: string): string {
    return nome
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9._-]/g, '_');
}

export async function enviarArquivo(caminho: string, uri: string, tipo?: string | null): Promise<void> {
    const resposta = await fetch(uri);
    const buffer = await resposta.arrayBuffer();
    const { error } = await supabase.storage.from(BUCKET_LAUDOS).upload(caminho, buffer, {
        contentType: tipo ?? 'application/octet-stream',
        upsert: false,
    });
    if (error) throw error;
}

export async function urlDoArquivo(caminho: string): Promise<string> {
    const { data, error } = await supabase.storage
        .from(BUCKET_LAUDOS)
        .createSignedUrl(caminho, VALIDADE_URL_SEGUNDOS);
    if (error) throw error;
    return data.signedUrl;
}

export async function apagarArquivo(caminho: string): Promise<void> {
    const { error } = await supabase.storage.from(BUCKET_LAUDOS).remove([caminho]);
    if (error) throw error;
}