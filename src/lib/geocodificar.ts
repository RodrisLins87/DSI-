/**
 * Converte um endereço em coordenadas (lat/lng) para o mapa de pacientes.
 *
 * Contrato combinado com o grupo (não mudou):
 *   coordenadasDoEndereco({ logradouro, numero, bairro, cidade, uf }) -> { lat, lng }  quando acha
 *                                                                      -> null          quando não acha
 *
 * Regras:
 *  - NUNCA lança erro: qualquer falha (sem internet, serviço fora do ar, endereço
 *    desconhecido, demora demais) devolve null.
 *  - O mapa agrupa os pacientes por BAIRRO, então basta a coordenada do bairro. Por isso a
 *    busca usa só "bairro, cidade, UF, Brasil". Logradouro e número do paciente NÃO são
 *    enviados a nenhum serviço externo (LGPD) e a busca fica mais simples e mais confiável.
 *  - Fonte principal: Nominatim (OpenStreetMap), gratuito e sem chave, funciona em qualquer
 *    celular. Reserva: o geocodificador do aparelho (expo-location), que em muitos Androids
 *    não existe ou não responde.
 *  - Descarta resultados fora do Brasil.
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

// Cada tentativa é cancelada se passar disso.
const TEMPO_LIMITE_MS = 8000;

// Caixa aproximada do território brasileiro. Resultado fora dela é descartado.
const LIMITES_BRASIL = { latMin: -34, latMax: 6, lngMin: -74, lngMax: -28 };

const dentroDoBrasil = (lat: number, lng: number): boolean =>
  lat >= LIMITES_BRASIL.latMin &&
  lat <= LIMITES_BRASIL.latMax &&
  lng >= LIMITES_BRASIL.lngMin &&
  lng <= LIMITES_BRASIL.lngMax;

/** Junta só as partes preenchidas: ["Boa Viagem", "", "Recife"] -> "Boa Viagem, Recife". */
const juntar = (partes: (string | undefined)[]): string =>
  partes
    .map((p) => (p ?? '').trim())
    .filter((p) => p.length > 0)
    .join(', ');

/** Nominatim (OpenStreetMap). A política do serviço pede que o app se identifique no User-Agent. */
async function viaNominatim(texto: string): Promise<Coordenadas | null> {
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);
  try {
    const url =
      'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=' +
      encodeURIComponent(texto);
    const resposta = await fetch(url, {
      signal: controle.signal,
      headers: {
        'User-Agent': 'VittaFlowApp/1.0 (projeto academico UFRPE)',
        'Accept-Language': 'pt-BR',
      },
    });
    if (!resposta.ok) return null;
    const lista = await resposta.json();
    if (!Array.isArray(lista) || lista.length === 0) return null;

    const lat = Number(lista[0].lat);
    const lng = Number(lista[0].lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (!dentroDoBrasil(lat, lng)) return null;
    return { lat, lng };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Reserva: geocodificador do próprio aparelho (pode não existir em alguns celulares). */
async function viaAparelho(texto: string): Promise<Coordenadas | null> {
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
    if ((endereco.bairro ?? '').trim().length === 0) return null;

    const texto = juntar([endereco.bairro, endereco.cidade, endereco.uf, 'Brasil']);

    const principal = await viaNominatim(texto);
    if (principal) return principal;

    return await viaAparelho(texto);
  } catch {
    return null; // garantia extra: esta função nunca lança erro
  }
}