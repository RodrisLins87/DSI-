// Formato dos anexos de um laudo e conversão do formato antigo (arquivo único)
// para a lista de arquivos. Usado pelo visualizador e pelas telas de laudo.

export type TipoArquivo = 'imagem' | 'pdf';

export const LIMITE_ARQUIVOS = 10;

export interface ArquivoLaudo {
  caminho?: string | null; // caminho no Supabase (ou no Firebase Storage, nos laudos antigos)
  url?: string | null; // URL direta (só laudos antigos do Firebase Storage)
  nome?: string;
  tipo?: TipoArquivo;
  storage?: 'supabase' | 'firebase';
}

// Arquivo escolhido no celular, ainda não enviado
export interface ArquivoEscolhido {
  uri: string;
  name: string;
  mimeType?: string | null;
  size?: number | null;
  tipo: TipoArquivo;
}

interface LaudoComArquivos {
  arquivos?: ArquivoLaudo[] | null;
  arquivoUrl?: string | null;
  arquivoCaminho?: string | null;
  arquivoStorage?: string | null;
}

export function tipoPelaReferencia(referencia?: string | null): TipoArquivo {
  const limpo = (referencia ?? '').split('?')[0].toLowerCase();
  return limpo.endsWith('.pdf') ? 'pdf' : 'imagem';
}

function nomeDaReferencia(referencia?: string | null): string {
  const limpo = decodeURIComponent((referencia ?? '').split('?')[0]);
  return limpo.split('/').pop() || 'Anexo';
}

/**
 * Devolve sempre uma lista de arquivos, seja o laudo novo (campo `arquivos`)
 * ou o antigo (arquivoUrl / arquivoCaminho / arquivoStorage).
 */
export function normalizarArquivos(laudo: LaudoComArquivos): ArquivoLaudo[] {
  if (Array.isArray(laudo.arquivos) && laudo.arquivos.length > 0) {
    return laudo.arquivos.map((a, i) => ({
      ...a,
      storage: a.storage ?? 'supabase',
      tipo: a.tipo ?? tipoPelaReferencia(a.caminho ?? a.url),
      nome: a.nome ?? `Anexo ${i + 1}`,
    }));
  }

  if (laudo.arquivoCaminho || laudo.arquivoUrl) {
    const supabase = laudo.arquivoStorage === 'supabase';
    const referencia = laudo.arquivoCaminho ?? laudo.arquivoUrl;
    return [
      {
        caminho: laudo.arquivoCaminho ?? null,
        url: supabase ? null : laudo.arquivoUrl ?? null,
        storage: supabase ? 'supabase' : 'firebase',
        tipo: tipoPelaReferencia(referencia),
        nome: nomeDaReferencia(referencia),
      },
    ];
  }

  return [];
}