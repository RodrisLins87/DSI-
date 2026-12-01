/**
 * Concentração dos pacientes da clínica por bairro, para o mapa.
 *
 * Devolve só TOTAIS por bairro (nunca nome, endereço, CPF ou outro dado individual: LGPD).
 * Formato igual ao de agruparPorBairro() de src/lib/concentracaoPacientes.ts:
 * lista ordenada do maior para o menor total.
 *
 * Busca os pacientes da clínica logada (where clinicaId == uid) toda vez que a tela
 * ganha foco, então cada conta vê só os próprios pacientes. Pacientes sem coordenadas
 * (cadastrados antes do CEP) ficam de fora até serem editados.
 */
import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { agruparPorBairro } from '../../lib/concentracaoPacientes';
type PacienteEntrada = Parameters<typeof agruparPorBairro>[0][number];

export interface ConcentracaoBairro {
  bairro: string;
  cidade: string;
  total: number;
  lat: number;
  lng: number;
}

export default function useConcentracaoPacientes(): { dados: ConcentracaoBairro[]; carregando: boolean } {
  const [dados, setDados] = useState<ConcentracaoBairro[]>([]);
  const [carregando, setCarregando] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let ativo = true;
      // Limpa o resultado anterior para nunca mostrar dados de outra conta enquanto carrega
      setDados([]);
      setCarregando(true);

      (async () => {
        const clinicaId = auth.currentUser?.uid;
        if (!clinicaId) {
          if (ativo) setCarregando(false);
          return;
        }
        try {
          const q = query(collection(db, 'pacientes'), where('clinicaId', '==', clinicaId));
          const snap = await getDocs(q);
          // Os documentos só são usados aqui dentro para agrupar; a tela recebe apenas os totais.
          const agrupado = agruparPorBairro(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as unknown as PacienteEntrada),);
          if (ativo) setDados(agrupado);
        } catch (e) {
          console.warn('Erro ao buscar pacientes para o mapa', e);
          if (ativo) setDados([]);
        } finally {
          if (ativo) setCarregando(false);
        }
      })();

      return () => {
        ativo = false;
      };
    }, []),
  );

  return { dados, carregando };
}