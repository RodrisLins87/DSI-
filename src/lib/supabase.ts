import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';
import * as FileSystem from 'expo-file-system/legacy';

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

export type MotivoErroArquivo = 'rede' | 'nao_encontrado' | 'ja_existe' | 'permissao' | 'desconhecido';

export class ErroArquivo extends Error {
    motivo: MotivoErroArquivo;
    constructor(motivo: MotivoErroArquivo, mensagem: string) {
        super(mensagem);
        this.name = 'ErroArquivo';
        this.motivo = motivo;
    }
}

function traduzirErro(e: unknown): ErroArquivo {
    if (e instanceof ErroArquivo) return e;

    const err = e as any;
    const texto = String(err?.message ?? err?.originalError?.message ?? '').toLowerCase();
    const status = String(err?.statusCode ?? err?.status ?? '');

    if (texto.includes('network') || texto.includes('failed to fetch') || texto.includes('timed out')) {
        return new ErroArquivo('rede', 'Sem conexão com o servidor. Verifique a internet e tente novamente.');
    }
    if (status === '404' || texto.includes('not found') || texto.includes('object not found')) {
        return new ErroArquivo('nao_encontrado', 'Arquivo não encontrado. Ele pode ter sido removido.');
    }
    if (status === '409' || texto.includes('already exists')) {
        return new ErroArquivo('ja_existe', 'Já existe um arquivo com esse nome.');
    }
    if (status === '401' || status === '403' || texto.includes('row-level security') || texto.includes('unauthorized')) {
        return new ErroArquivo('permissao', 'Sem permissão para acessar este arquivo.');
    }
    return new ErroArquivo('desconhecido', 'Não foi possível concluir a operação com o arquivo.');
}

export function nomeSeguro(nome: string): string {
    return nome
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9._-]/g, '_');
}

function base64ParaBytes(b64: string): Uint8Array {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
}

async function lerBase64(uri: string): Promise<string> {
    try {
        return await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
    } catch (primeiroErro) {
        console.log('[enviarArquivo] leitura direta falhou:', primeiroErro, uri);
        // Segunda tentativa: copia para um nome simples no cache e lê dali
        const destino = `${FileSystem.cacheDirectory}upload_${Date.now()}`;
        await FileSystem.copyAsync({ from: uri, to: destino });
        try {
            return await FileSystem.readAsStringAsync(destino, { encoding: 'base64' });
        } finally {
            FileSystem.deleteAsync(destino, { idempotent: true }).catch(() => {});
        }
    }
}

export async function enviarArquivo(caminho: string, uri: string, tipo?: string | null): Promise<void> {
    try {
        let base64: string;
        try {
            base64 = await lerBase64(uri);
        } catch (leitura) {
            console.log('[enviarArquivo] falha ao ler arquivo:', leitura, uri);
            throw new ErroArquivo('desconhecido', 'Não foi possível ler o arquivo selecionado.');
        }
        if (!base64) {
            throw new ErroArquivo('desconhecido', 'O arquivo selecionado está vazio.');
        }
        const bytes = base64ParaBytes(base64);
        const { error } = await supabase.storage
            .from(BUCKET_LAUDOS)
            .upload(caminho, bytes.buffer as ArrayBuffer, {
                contentType: tipo ?? 'application/octet-stream',
                upsert: false,
            });
        if (error) throw error;
    } catch (e) {
        throw traduzirErro(e);
    }
}

export async function urlDoArquivo(caminho: string): Promise<string> {
    try {
        const { data, error } = await supabase.storage
            .from(BUCKET_LAUDOS)
            .createSignedUrl(caminho, VALIDADE_URL_SEGUNDOS);
        if (error) throw error;
        if (!data?.signedUrl) {
            throw new ErroArquivo('nao_encontrado', 'Arquivo não encontrado. Ele pode ter sido removido.');
        }
        return data.signedUrl;
    } catch (e) {
        throw traduzirErro(e);
    }
}

export async function tentarUrlDoArquivo(
    caminho: string
): Promise<{ url: string | null; erro: ErroArquivo | null }> {
    try {
        return { url: await urlDoArquivo(caminho), erro: null };
    } catch (e) {
        return { url: null, erro: traduzirErro(e) };
    }
}

export async function apagarArquivo(caminho: string): Promise<void> {
    try {
        const { error } = await supabase.storage.from(BUCKET_LAUDOS).remove([caminho]);
        if (error) throw error;
    } catch (e) {
        throw traduzirErro(e);
    }
}