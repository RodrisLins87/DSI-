import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { doc, getDoc, collection, query, where, getCountFromServer, type Query } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { signOut } from 'firebase/auth';
import BarraNavegacao from '../../utils/BarraNavegacao';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ResumoClinica from './components/ResumoClinica';
import MapaFaltasResumo from './components/MapaFaltasResumo';
import CarrosselPropaganda from './components/CarrosselPropaganda';

interface Contadores {
  pacientes: number;
  responsaveis: number;
  medicos: number;
  laudos: number;
  laudosComArquivo: number;
  consultasHoje: number;
}

// Conta uma consulta sem derrubar a Home inteira se ela for negada ou falhar
async function contar(nome: string, consulta: Query): Promise<number> {
  try {
    const snap = await getCountFromServer(consulta);
    return snap.data().count;
  } catch (erro) {
    console.log(`Erro ao contar ${nome}:`, erro);
    return 0;
  }
}

export default function HomeScreen({ navigation }: { navigation: any }) {
  const insets = useSafeAreaInsets();
  const [nomeClinica, setNomeClinica] = useState<string>('Clínica');
  const [contadores, setContadores] = useState<Contadores>({
    pacientes: 0,
    responsaveis: 0,
    medicos: 0,
    laudos: 0,
    laudosComArquivo: 0,
    consultasHoje: 0,
  });
  const [loading, setLoading] = useState<boolean>(true);

  async function handleLogout(): Promise<void> {
    try {
      await signOut(auth);
    } catch (error) {
      console.log('Erro ao fazer logout:', error);
      Alert.alert('Erro', 'Não foi possível sair da conta.');
    }
  }

  useEffect(() => {
    async function carregarDados(): Promise<void> {
      const clinicaId = auth.currentUser?.uid;
      if (!clinicaId) return;
      console.log('clinicaId do app:', clinicaId);
      console.log('uid do Firebase Auth:', auth.currentUser?.uid);

      try {
        // 1. Nome da clínica
        const clinicaSnap = await getDoc(doc(db, 'clinicas', clinicaId));
        if (clinicaSnap.exists()) {
          setNomeClinica(clinicaSnap.data().nome ?? 'Clínica');
        }

        // 2. Contagens de cada coleção, filtradas pela clínica logada
        // OBS: isso pressupõe que cada documento em 'pacientes', 'dependentes' etc.
        // tem um campo 'clinicaId' salvo. Ajuste o nome do campo se o time
        // combinou outro nome.
        // Os laudos ficam em clinicas/{clinicaId}/laudos (é onde a LaudoAddScreen salva)
        const laudosRef = collection(db, 'clinicas', clinicaId, 'laudos');
        const [pacientes, responsaveis, medicos, laudos, laudosComArquivo] = await Promise.all([
          contar('pacientes', query(collection(db, 'pacientes'), where('clinicaId', '==', clinicaId))),
          contar('responsaveis', query(collection(db, 'responsaveis'), where('clinicaId', '==', clinicaId))),
          contar('medicos', query(collection(db, 'medicos'), where('clinicaId', '==', clinicaId))),
          contar('laudos', laudosRef),
          contar('laudosComArquivo', query(laudosRef, where('arquivoUrl', '!=', null))),
        ]);

        setContadores({
          pacientes,
          responsaveis,
          medicos,
          laudos,
          laudosComArquivo,
          consultasHoje: 0, // TODO: somar quando a coleção 'consultas' existir com campo de data
        });
      } catch (error) {
        // Se as coleções ainda não existem, o Firestore não quebra, só retorna 0.
        // Esse catch cobre outros erros (ex: falta de permissão nas regras do Firestore).
        console.log('Erro ao carregar dados da Home:', error);
      } finally {
        setLoading(false);
      }
    }

    carregarDados();
  }, []);

  // % dos laudos que já têm o arquivo do exame anexado
  const pctComArquivo =
    contadores.laudos > 0 ? Math.round((contadores.laudosComArquivo / contadores.laudos) * 100) : 0;

  return (
    <View style={styles.container}>
      {/* Cabeçalho */}
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View style={styles.headerLeft}>
          <Ionicons name="business" size={22} color="#0E3D3A" />
          <Text style={styles.headerTitle} numberOfLines={1}>
            Olá, {nomeClinica}
          </Text>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity>
            <Ionicons
              name="notifications-outline"
              size={24}
              color="#0E3D3A"
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleLogout}
            style={styles.logoutButton}
          >
            <Ionicons
              name="log-out-outline"
              size={24}
              color="#B0342A"
            />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <ResumoClinica />
        <MapaFaltasResumo />
        <CarrosselPropaganda />

        {/* Card grande: Pacientes */}
        <TouchableOpacity
          style={styles.cardFull}
          onPress={() => navigation.navigate('Pacientes')}
        >
          <View style={[styles.iconCircle, { backgroundColor: '#0E3D3A' }]}>
            <Ionicons name="person" size={20} color="#FFFFFF" />
          </View>
          <Text style={styles.cardLabel}>Pacientes</Text>
          <Text style={styles.cardValue}>{contadores.pacientes.toLocaleString('pt-BR')}</Text>
        </TouchableOpacity>

        {/* Linha com dois cards menores */}
        <View style={styles.row}>
          <TouchableOpacity
            style={styles.cardHalf}
            onPress={() => navigation.navigate('ListagemResponsaveis')}
  >
          <View style={[styles.iconCircle, { backgroundColor: '#3FD9C4' }]}>
        <Ionicons name="people" size={20} color="#FFFFFF" />
        </View>
        <Text style={styles.cardLabel}>Responsáveis</Text>
        <Text style={styles.cardValue}>{contadores.responsaveis.toLocaleString('pt-BR')}</Text>
        </TouchableOpacity>

          <TouchableOpacity 
            style={styles.cardHalf}
            onPress={() => navigation.navigate('ListagemMedicos')}
          >
            <View style={[styles.iconCircle, { backgroundColor: '#B0342A' }]}>
              <Ionicons name="medkit" size={20} color="#FFFFFF" />
            </View>
            <Text style={styles.cardLabel}>Médicos</Text>
            <Text style={styles.cardValue}>{contadores.medicos}</Text>
          </TouchableOpacity>
        </View>

        {/* Card Laudos/Exames com barra de progresso */}
        <TouchableOpacity 
        style={styles.cardFull}
        onPress={() => navigation.navigate('Laudos')}>
          <View style={[styles.iconCircle, { backgroundColor: '#DCE7F5' }]}>
            <Ionicons name="document-text" size={20} color="#3E5C76" />
          </View>
          <Text style={styles.cardLabel}>Laudos/Exames</Text>
          <Text style={styles.cardValue}>{contadores.laudos}</Text>
          <View style={styles.progressBarBg}>
            <View style={[styles.progressBarFill, { width: `${pctComArquivo}%` }]} />
          </View>
          <Text style={styles.progressText}>
            {contadores.laudos > 0
              ? `${pctComArquivo}% com arquivo anexado`
              : 'Nenhum laudo cadastrado'}
          </Text>
        </TouchableOpacity>

        {/* Card escuro: Consultas do Dia */}
        <TouchableOpacity
          style={styles.cardDark}
          onPress={() => navigation.navigate('Consultas')}
        >
          <View style={[styles.iconCircle, { backgroundColor: 'rgba(255,255,255,0.15)' }]}>
            <Ionicons name="calendar" size={20} color="#FFFFFF" />
          </View>
          <Text style={styles.cardLabelDark}>Consultas do Dia</Text>
          <Text style={styles.cardValueDark}>{contadores.consultasHoje}</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Rodapé de navegação */}
      <BarraNavegacao ativa="inicio" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F4F6F8',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E5E9',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#0E3D3A',
    marginLeft: 8,
    flexShrink: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  logoutButton: {
    padding: 4,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 24,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  cardFull: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E5E9',
    padding: 18,
    marginBottom: 12,
  },
  cardHalf: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E5E9',
    padding: 18,
    marginBottom: 12,
    width: '48%',
  },
  cardDark: {
    backgroundColor: '#0E3D3A',
    borderRadius: 16,
    padding: 18,
    marginBottom: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  cardLabel: {
    fontSize: 14,
    color: '#5A6B69',
    marginBottom: 4,
  },
  cardValue: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#0E3D3A',
  },
  cardLabelDark: {
    fontSize: 14,
    color: '#C8D6D3',
    marginBottom: 4,
  },
  cardValueDark: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  progressBarBg: {
    height: 6,
    backgroundColor: '#E2E5E9',
    borderRadius: 3,
    marginTop: 12,
    marginBottom: 8,
  },
  progressBarFill: {
    height: 6,
    backgroundColor: '#0E3D3A',
    borderRadius: 3,
  },
  progressText: {
    fontSize: 13,
    color: '#5A6B69',
  },
  tabBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#E2E5E9',
    backgroundColor: '#FFFFFF',
  },
  tabItem: {
    alignItems: 'center',
  },
  tabLabel: {
    fontSize: 12,
    color: '#5A6B69',
    marginTop: 2,
  },
});