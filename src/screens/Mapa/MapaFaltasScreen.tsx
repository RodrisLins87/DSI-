import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COR, CabecalhoTela } from '../Consultas/components/AgendamentoCampos';
import { FONT } from '../../global/fonts';
import { corDaConcentracao, diametroDoCirculo, faixasDaConcentracao, pct } from './utils';
import useConcentracaoPacientes from './useConcentracaoPacientes';

// Zoom usado quando a camada tem um ponto só (fitToCoordinates num ponto daria zoom máximo).
const DELTA_UM_PONTO = 0.03;
const MARGEM_MAPA = { top: 40, right: 40, bottom: 260, left: 40 };

/**
 * Mapa de pacientes da clínica por bairro.
 *
 * Cada círculo é um bairro: tamanho e cor são o TOTAL de pacientes cadastrados na clínica
 * logada (useConcentracaoPacientes). Só totais por bairro, nenhum dado individual (LGPD).
 * Pacientes sem coordenadas (cadastrados antes do CEP) ficam de fora até serem editados.
 */
export default function MapaFaltasScreen({ navigation }: { navigation: any }) {
  const insets = useSafeAreaInsets();
  const mapRef = useRef<MapView>(null);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [mapaPronto, setMapaPronto] = useState(false);
  const jaAjustou = useRef(false);

  const { dados: pacientesBairro, carregando } = useConcentracaoPacientes();
  const maiorPacientes = Math.max(1, ...pacientesBairro.map((b) => b.total));
  const totalPacientes = pacientesBairro.reduce((s, b) => s + b.total, 0);
  const chaveBairro = (b: { bairro: string; cidade: string }) => `${b.bairro}|${b.cidade}`;
  const bairroAtual = pacientesBairro.find((b) => chaveBairro(b) === selecionado) ?? null;

  // Enquadra os pontos dos pacientes. Lista vazia: não mexe no mapa.
  function ajustarMapa() {
    const pontos = pacientesBairro.map((b) => ({ latitude: b.lat, longitude: b.lng }));
    if (pontos.length === 0) return;
    const animado = jaAjustou.current; // a primeira vez (ao abrir a tela) é sem animação, como antes
    jaAjustou.current = true;
    if (pontos.length === 1) {
      mapRef.current?.animateToRegion(
        { ...pontos[0], latitudeDelta: DELTA_UM_PONTO, longitudeDelta: DELTA_UM_PONTO },
        animado ? 500 : 0,
      );
      return;
    }
    mapRef.current?.fitToCoordinates(pontos, { edgePadding: MARGEM_MAPA, animated: animado });
  }

  // Ao abrir e quando os dados de pacientes chegam.
  useEffect(() => {
    if (mapaPronto) ajustarMapa();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapaPronto, pacientesBairro]);

  return (
    <View style={st.container}>
      <CabecalhoTela titulo="Mapa de Pacientes" onVoltar={() => navigation.goBack()} />

      <View style={st.mapaArea}>
        <MapView
          ref={mapRef}
          style={st.mapa}
          initialRegion={{ latitude: -8.05, longitude: -34.9, latitudeDelta: 0.2, longitudeDelta: 0.2 }}
          onMapReady={() => setMapaPronto(true)}
          onPress={() => setSelecionado(null)}
          toolbarEnabled={false}
        >
          {pacientesBairro.map((b) => {
            const d = diametroDoCirculo(b.total, maiorPacientes);
            const ativo = chaveBairro(b) === selecionado;
            return (
              <Marker
                key={`${chaveBairro(b)}-${ativo}`} // recria o marcador quando muda a seleção
                coordinate={{ latitude: b.lat, longitude: b.lng }}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
                zIndex={ativo ? 10 : Math.round(100 - d)} // círculos menores ficam por cima dos grandes
                onPress={(e: any) => {
                  e.stopPropagation?.();
                  setSelecionado(chaveBairro(b));
                }}
              >
                <View
                  style={[
                    st.circulo,
                    {
                      width: d,
                      height: d,
                      borderRadius: d / 2,
                      backgroundColor: corDaConcentracao(b.total, maiorPacientes),
                      borderWidth: ativo ? 3 : 1.5,
                      borderColor: ativo ? COR.escuro : COR.branco,
                    },
                  ]}
                />
              </Marker>
            );
          })}
        </MapView>

        {!carregando && pacientesBairro.length === 0 && (
          <View style={st.aviso}>
            <Text style={st.avisoTitulo}>Nenhum paciente com localização ainda</Text>
            <Text style={st.avisoTexto}>O mapa aparece quando houver pacientes com endereço cadastrado.</Text>
          </View>
        )}
      </View>

      <View style={[st.painel, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
        {bairroAtual ? (
          <>
            <Text style={st.nome}>{bairroAtual.bairro}</Text>
            <Text style={st.detalhe}>{bairroAtual.cidade}</Text>
            <View style={st.linhaTaxa}>
              <Text style={st.taxa}>{bairroAtual.total.toLocaleString('pt-BR')}</Text>
              <Text style={st.taxaRotulo}>{bairroAtual.total === 1 ? 'paciente' : 'pacientes'}</Text>
            </View>
            <Text style={st.detalhe}>
              {pct((bairroAtual.total / Math.max(1, totalPacientes)) * 100)}% dos pacientes com localização
            </Text>
          </>
        ) : (
          <>
            <Text style={st.nome}>Pacientes por bairro</Text>
            <Text style={st.detalhe}>
              {carregando
                ? 'Carregando pacientes…'
                : 'Toque em um círculo. Tamanho e cor = nº de pacientes cadastrados.'}
            </Text>
          </>
        )}

        {pacientesBairro.length > 0 && (
          <View style={st.legenda}>
            {faixasDaConcentracao(maiorPacientes).map((f) => (
              <View key={f.cor} style={st.legendaItem}>
                <View style={[st.legendaCor, { backgroundColor: f.cor }]} />
                <Text style={st.legendaTexto}>{f.rotulo}</Text>
              </View>
            ))}
          </View>
        )}

        <Text style={st.fonte}>Somente totais por bairro. Nenhum endereço individual é exibido.</Text>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: COR.fundo },
  mapaArea: { flex: 1 },
  mapa: { flex: 1 },
  circulo: { opacity: 0.9 },
  painel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COR.branco,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: 1,
    borderColor: COR.borda,
    paddingTop: 16,
    paddingHorizontal: 20,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
    elevation: 10,
  },
  nome: { fontFamily: FONT.semibold, fontSize: 18, lineHeight: 26, color: COR.escuro },
  linhaTaxa: { flexDirection: 'row', alignItems: 'baseline', marginTop: 2 },
  taxa: { fontFamily: FONT.bold, fontSize: 32, lineHeight: 40, color: COR.texto },
  taxaRotulo: { fontFamily: FONT.medium, fontSize: 14, color: COR.suave, marginLeft: 8 },
  detalhe: { fontFamily: FONT.regular, fontSize: 14, lineHeight: 22, color: COR.suave, marginTop: 2 },
  legenda: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12 },
  legendaItem: { flexDirection: 'row', alignItems: 'center', marginRight: 14, marginBottom: 4 },
  legendaCor: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginRight: 6,
    borderWidth: 1,
    borderColor: COR.borda,
  },
  legendaTexto: { fontFamily: FONT.medium, fontSize: 12, color: COR.suave },
  fonte: { fontFamily: FONT.regular, fontSize: 11, lineHeight: 16, color: COR.placeholder, marginTop: 8 },
  aviso: {
    position: 'absolute',
    top: 16, // relativo à área do mapa (abaixo do seletor)
    left: 20,
    right: 20,
    backgroundColor: COR.branco,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COR.borda,
    padding: 16,
  },
  avisoTitulo: { fontFamily: FONT.semibold, fontSize: 14, color: COR.escuro },
  avisoTexto: { fontFamily: FONT.regular, fontSize: 13, lineHeight: 20, color: COR.suave, marginTop: 4 },
});