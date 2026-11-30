/**
 * Consulta de CEP na ViaCEP (https://viacep.com.br), serviço público e gratuito.
 *
 * Contrato combinado com o grupo:
 *   buscarCep(cep) -> { logradouro, bairro, cidade, uf }  quando o CEP existe
 *                  -> null                                quando o CEP NÃO existe
 *
 * Se a REDE falhar (sem internet, timeout, ViaCEP fora do ar), a função LANÇA um erro
 * (ErroConsultaCep). Assim a tela consegue mostrar mensagens diferentes para
 * "CEP não encontrado" e "sem conexão".
 */

export interface EnderecoCep {
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
}

/** Erro de rede / serviço indisponível (diferente de "CEP não existe"). */
export class ErroConsultaCep extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroConsultaCep';
  }
}

const TEMPO_LIMITE_MS = 8000;

/** Deixa só os dígitos: "50740-560" -> "50740560". */
export const limparCep = (cep: string): string => cep.replace(/\D/g, '');

/** true se o CEP tem exatamente 8 dígitos (com ou sem máscara). */
export const cepCompleto = (cep: string): boolean => limparCep(cep).length === 8;

export async function buscarCep(cep: string): Promise<EnderecoCep | null> {
  const digitos = limparCep(cep);

  // CEP incompleto nem chega a ser consultado: não existe.
  if (digitos.length !== 8) return null;

  // Cancela a requisição se a ViaCEP demorar demais.
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);

  let resposta: Response;
  try {
    resposta = await fetch(`https://viacep.com.br/ws/${digitos}/json/`, { signal: controle.signal });
  } catch {
    throw new ErroConsultaCep('Não foi possível consultar o CEP. Verifique sua conexão.');
  } finally {
    clearTimeout(timer);
  }

  // A ViaCEP responde 400 para formato inválido: tratamos como "não existe".
  if (resposta.status === 400) return null;
  if (!resposta.ok) {
    throw new ErroConsultaCep('Serviço de CEP indisponível. Tente novamente.');
  }

  let dados: any;
  try {
    dados = await resposta.json();
  } catch {
    throw new ErroConsultaCep('Resposta inválida do serviço de CEP.');
  }

  // CEP com formato válido mas inexistente: ViaCEP devolve { "erro": true } (ou "true" como texto).
  if (!dados || dados.erro === true || dados.erro === 'true') return null;

  return {
    logradouro: dados.logradouro ?? '',
    bairro: dados.bairro ?? '',
    cidade: dados.localidade ?? '', // a ViaCEP chama a cidade de "localidade"
    uf: dados.uf ?? '',
  };
}