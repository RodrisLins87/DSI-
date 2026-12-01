/**
 * Concentração de pacientes por bairro, para o mapa.
 *
 * Contrato combinado com o grupo:
 *   agruparPorBairro(pacientes) -> [{ bairro, cidade, total, lat, lng }]
 *   ordenada do MAIOR para o MENOR total.
 *
 * - lat/lng de cada bairro = MÉDIA das coordenadas dos pacientes daquele bairro.
 * - Paciente sem bairro ou sem coordenadas é IGNORADO. É o caso dos pacientes antigos
 *   (cadastrados antes do CEP): ficam fora da contagem até serem editados e salvos de novo.
 * - A saída tem só TOTAIS por região. Nome, CPF, logradouro, número etc. nunca saem daqui (LGPD).
 */

/** Um paciente do Firestore. Só estes campos são lidos; o resto do documento é ignorado. */
export interface PacienteParaAgrupar {
  bairro?: string | null;
  cidade?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface ConcentracaoBairro {
  bairro: string;
  cidade: string;
  total: number;
  lat: number;
  lng: number;
}

/** Deixa em minúsculo e sem acento: "Várzea " e "VARZEA" viram o mesmo bairro. */
const normalizar = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

const ehCoordenada = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function agruparPorBairro(pacientes: PacienteParaAgrupar[]): ConcentracaoBairro[] {
  const grupos = new Map<
    string,
    { bairro: string; cidade: string; total: number; somaLat: number; somaLng: number }
  >();

  for (const p of pacientes ?? []) {
    const bairro = (p.bairro ?? '').trim();
    const cidade = (p.cidade ?? '').trim();

    // Ignora quem não tem bairro ou coordenadas (inclui pacientes antigos, sem CEP).
    if (bairro.length === 0) continue;
    if (!ehCoordenada(p.lat) || !ehCoordenada(p.lng)) continue;

    // Bairros de mesmo nome em cidades diferentes ficam separados.
    const chave = `${normalizar(bairro)}|${normalizar(cidade)}`;
    const grupo = grupos.get(chave);
    if (grupo) {
      grupo.total += 1;
      grupo.somaLat += p.lat;
      grupo.somaLng += p.lng;
    } else {
      // Guarda a grafia do primeiro paciente para exibir.
      grupos.set(chave, { bairro, cidade, total: 1, somaLat: p.lat, somaLng: p.lng });
    }
  }

  return Array.from(grupos.values())
    .map((g) => ({
      bairro: g.bairro,
      cidade: g.cidade,
      total: g.total,
      lat: g.somaLat / g.total,
      lng: g.somaLng / g.total,
    }))
    .sort((a, b) => b.total - a.total || a.bairro.localeCompare(b.bairro, 'pt-BR'));
}