import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { useNavigation } from '@react-navigation/native';
import { corDaConcentracao, diametroDoCirculo } from '../../Mapa/utils';
import useConcentracaoPacientes from '../../Mapa/useConcentracaoPacientes';

/**
 * Mini mapa da Home: concentração dos pacientes da clínica por bairro (só visualização).
 * Usa os mesmos dados da tela completa (useConcentracaoPacientes): só totais por bairro,
 * nenhum dado individual (LGPD). Tocar em qualquer parte abre a tela completa (MapaFaltas).
 */

// Círculos menores que na tela cheia, porque o mapa aqui tem só ~220px de altura.
const ESCALA_CIRCULO = 0.6;
const DELTA_MINIMO = 0.03;
const REGIAO_PADRAO = { latitude: -8.05, longitude: -34.9, latitudeDelta: 0.2, longitudeDelta: 0.2 };

// Região que enquadra todos os bairros, com uma folga nas bordas.
function regiaoDosPontos(pontos: { lat: number; lng: number }[]) {
  if (pontos.length === 0) return REGIAO_PADRAO;
  const lats = pontos.map((p) => p.lat);
  const lngs = pontos.map((p) => p.lng);
  const [minLat, maxLat] = [Math.min(...lats), Math.max(...lats)];
  const [minLng, maxLng] = [Math.min(...lngs), Math.max(...lngs)];
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max((maxLat - minLat) * 1.4, DELTA_MINIMO),
    longitudeDelta: Math.max((maxLng - minLng) * 1.4, DELTA_MINIMO),
  };
}

export default function MapaFaltasResumo() {
  const navigation = useNavigation<any>();
  const mapRef = useRef<MapView>(null);
  const [mapaPronto, setMapaPronto] = useState(false);
  const { dados: bairros, carregando } = useConcentracaoPacientes();

  const maior = Math.max(1, ...bairros.map((b) => b.total));
  const regiao = useMemo(() => regiaoDosPontos(bairros), [bairros]);
  const top3 = bairros.slice(0, 3); // a lista já vem do maior para o menor total

  // Reenquadra o mapa quando os dados chegam (o initialRegion só vale na primeira vez).
  useEffect(() => {
    if (mapaPronto) mapRef.current?.animateToRegion(regiao, 0);
  }, [mapaPronto, regiao]);

  return (
    <Pressable style={styles.card} onPress={() => navigation.navigate('MapaFaltas')}>
      <Text style={styles.titulo}>Pacientes por bairro</Text>
      <Text style={styles.legenda}>Toque para ver detalhes · só totais por bairro</Text>

      {/* pointerEvents="none": o toque passa direto para o Pressable em vez de ficar no mapa */}
      <View style={styles.mapaBox} pointerEvents="none">
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          initialRegion={regiao}
          onMapReady={() => setMapaPronto(true)}
          scrollEnabled={false}
          zoomEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
        >
          {bairros.map((b) => {
            const d = diametroDoCirculo(b.total, maior, ESCALA_CIRCULO);
            return (
              <Marker
                key={`${b.bairro}|${b.cidade}`}
                coordinate={{ latitude: b.lat, longitude: b.lng }}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
                zIndex={Math.round(100 - d)} // círculos menores ficam por cima dos grandes
              >
                <View
                  style={{
                    width: d,
                    height: d,
                    borderRadius: d / 2,
                    backgroundColor: corDaConcentracao(b.total, maior),
                    opacity: 0.9,
                    borderWidth: 1,
                    borderColor: '#FFFFFF',
                  }}
                />
              </Marker>
            );
          })}
        </MapView>

        {!carregando && bairros.length === 0 && (
          <View style={styles.aviso}>
            <Text style={styles.avisoTexto}>Cadastre pacientes com CEP para ver o mapa.</Text>
          </View>
        )}
      </View>

      {top3.map((b) => (
        <Text key={`${b.bairro}|${b.cidade}`} style={styles.topLinha}>
          {b.bairro} · {b.total.toLocaleString('pt-BR')} {b.total === 1 ? 'paciente' : 'pacientes'}
        </Text>
      ))}
    </Pressable>
  );
}

// Mesmas cores dos cards da HomeScreen.
const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E5E9',
    padding: 18,
    marginBottom: 12,
  },
  titulo: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#0E3D3A',
  },
  legenda: {
    fontSize: 12,
    color: '#5A6B69',
    marginTop: 2,
    marginBottom: 12,
  },
  mapaBox: {
    height: 220,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 12,
  },
  aviso: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 10,
    padding: 10,
  },
  avisoTexto: {
    fontSize: 13,
    color: '#0E3D3A',
    textAlign: 'center',
  },
  topLinha: {
    fontSize: 14,
    color: '#0E3D3A',
    marginTop: 4,
  },
});