/**
 * Converte um endereço em coordenadas (lat/lng) usando o geocodificador do próprio
 * celular, por meio do expo-location (geocodeAsync). Não precisa de chave de API.
 *
 * Contrato combinado com o grupo:
 *   coordenadasDoEndereco({ logradouro, numero, bairro, cidade, uf }) -> { lat, lng }  quando acha
 *                                                                      -> null          quando não acha
 *
 * Regras:
 *  - NUNCA lança erro: qualquer falha (sem internet, sem serviço de geocodificação,
 *    endereço desconhecido, demora demais) devolve null.
 *  - Primeiro tenta o endereço completo; se não achar, tenta só bairro + cidade.
 *  - Descarta resultados fora do Brasil (um "Rua das Flores" de outro país não vale).
 *
 * Quem chama (a tela de paciente) grava o resultado no Firestore UMA vez, no salvamento.
 * Assim o mapa nunca precisa consultar serviço externo ao abrir.
 */
import * as Location from 'expo-location';

export interface EnderecoParaGeocodificar {
  logradouro?: string;
  numero?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
}

export interface Coordenadas {
  lat: number;
  lng: number;
}

// Cada tentativa é cancelada se passar disso (o geocodeAsync às vezes fica pendurado sem erro).
const TEMPO_LIMITE_MS = 8000;

// Caixa aproximada do território brasileiro. Resultado fora dela é descartado.
const LIMITES_BRASIL = { latMin: -34, latMax: 6, lngMin: -74, lngMax: -28 };

const dentroDoBrasil = (lat: number, lng: number): boolean =>
  lat >= LIMITES_BRASIL.latMin &&
  lat <= LIMITES_BRASIL.latMax &&
  lng >= LIMITES_BRASIL.lngMin &&
  lng <= LIMITES_BRASIL.lngMax;

/** Junta só as partes preenchidas: ["Rua A", "", "Boa Viagem"] -> "Rua A, Boa Viagem". */
const juntar = (partes: (string | undefined)[]): string =>
  partes
    .map((p) => (p ?? '').trim())
    .filter((p) => p.length > 0)
    .join(', ');

/** Tenta geocodificar um texto. Devolve null em qualquer falha ou resultado inválido. */
async function tentar(texto: string): Promise<Coordenadas | null> {
  if (texto.trim().length === 0) return null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const limite = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), TEMPO_LIMITE_MS);
    });
    const resultados = await Promise.race([Location.geocodeAsync(texto), limite]);
    if (!resultados || resultados.length === 0) return null;

    const { latitude, longitude } = resultados[0];
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    if (!dentroDoBrasil(latitude, longitude)) return null;

    return { lat: latitude, lng: longitude };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function coordenadasDoEndereco(endereco: EnderecoParaGeocodificar): Promise<Coordenadas | null> {
  try {
    const cidadeUf = juntar([endereco.cidade, endereco.uf]);
    const cidadeUfPais = `${cidadeUf}${cidadeUf ? ', ' : ''}Brasil`;

    // 1ª tentativa: endereço completo ("Rua X, 123, Bairro, Recife, PE, Brasil").
    // Só vale a pena se houver logradouro.
    if ((endereco.logradouro ?? '').trim().length > 0) {
      const completo = await tentar(
        juntar([endereco.logradouro, endereco.numero, endereco.bairro, cidadeUf, 'Brasil']),
      );
      if (completo) return completo;
    }

    // 2ª tentativa: só bairro + cidade (o suficiente para o mapa, que agrupa por bairro).
    if ((endereco.bairro ?? '').trim().length > 0) {
      const aproximado = await tentar(juntar([endereco.bairro, cidadeUfPais]));
      if (aproximado) return aproximado;
    }

    return null;
  } catch {
    return null; // garantia extra: esta função nunca lança erro
  }
}