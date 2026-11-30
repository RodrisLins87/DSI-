export const LIMITE_ARQUIVOS = 10;

// Formato de cada anexo no Firestore (contrato do PDF).
// storage e url são opcionais: só existem para os laudos antigos do Firebase.
export type ArquivoLaudo = {
    caminho: string;
    nome: string;
    tipo: 'imagem' | 'pdf';
    storage?: 'supabase' | 'firebase';
    url?: string | null;
};

// Arquivo escolhido no celular, ainda não enviado
export type ArquivoEscolhido = {
    uri: string;
    name: string;
    mimeType?: string | null;
    size?: number | null;
    tipo: 'imagem' | 'pdf';
};

export function tipoDoArquivo(mimeType?: string | null, nome?: string | null): 'imagem' | 'pdf' {
    const texto = `${mimeType ?? ''} ${nome ?? ''}`.toLowerCase();
    return texto.includes('pdf') ? 'pdf' : 'imagem';
}

// Converte o laudo (novo ou antigo) em uma lista de arquivos
export function normalizarArquivos(laudo: any): ArquivoLaudo[] {
    if (Array.isArray(laudo?.arquivos) && laudo.arquivos.length > 0) {
        return laudo.arquivos.map((a: ArquivoLaudo) => ({
            ...a,
            storage: a.storage ?? 'supabase',
        }));
    }

    // Formato antigo: um único arquivo em campos soltos
    if (laudo?.arquivoCaminho || laudo?.arquivoUrl) {
        return [
            {
                caminho: laudo.arquivoCaminho ?? '',
                nome: laudo.nomeArquivo ?? 'arquivo',
                tipo: tipoDoArquivo(laudo.arquivoTipo, laudo.nomeArquivo),
                // Laudos antigos sem esse campo estão no Firebase
                storage: laudo.arquivoStorage ?? 'firebase',
                url: laudo.arquivoUrl ?? null,
            },
        ];
    }

    return [];
}