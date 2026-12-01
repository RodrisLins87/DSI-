import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Alert, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { collection, addDoc, doc, getDoc, getDocs, updateDoc, query, where, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { maskCPF, maskPhone, maskDate, maskCEP, isValidDate } from '../../utils/masks';
import { buscarCep, limparCep } from '../../lib/cep';
import { coordenadasDoEndereco } from '../../lib/geocodificar';

// Situação da consulta do CEP na ViaCEP
// vazio: nada digitado | incompleto: menos de 8 dígitos | buscando: consultando
// ok: endereço preenchido | naoEncontrado: CEP não existe | erroRede: falha de conexão
type StatusCep = 'vazio' | 'incompleto' | 'buscando' | 'ok' | 'naoEncontrado' | 'erroRede';

// Mesma paleta usada em NovaConsultaScreen.tsx
const COR = {
  fundo: '#F8F9FF',
  escuro: '#00353F',
  botao: '#004D5B',
  borda: '#BFC8CB',
  texto: '#1A2E35',
  suave: '#5B6B70',
  desabilitado: '#B8C0C4',
};

// remove acentos e deixa minúsculo para a busca (igual às outras telas)
const normalizar = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Texto que identifica o endereço. Serve para saber se o endereço mudou desde que o paciente foi salvo
// (se não mudou, reaproveitamos lat/lng e não consultamos o geocodificador de novo).
const chaveEndereco = (e: { logradouro: string; numero: string; bairro: string; cidade: string; uf: string }): string =>
  [e.logradouro, e.numero, e.bairro, e.cidade, e.uf].map((p) => normalizar(p.trim())).join('|');

// "15/05/2010" -> idade em anos. Retorna null se a data for inválida ou estiver incompleta.
function calcularIdade(dataNascimento: string): number | null {
  if (!isValidDate(dataNascimento)) return null;
  const [dia, mes, ano] = dataNascimento.split('/').map(Number);
  const hoje = new Date();
  let idade = hoje.getFullYear() - ano;
  const jaFezAniversario =
    hoje.getMonth() + 1 > mes || (hoje.getMonth() + 1 === mes && hoje.getDate() >= dia);
  if (!jaFezAniversario) idade -= 1;
  return idade;
}

/**
 * Tela única de formulário de paciente (cadastro + edição).
 *
 * Como ela decide o modo:
 *  - navigation.navigate('FormularioPaciente')                     -> CADASTRO
 *  - navigation.navigate('FormularioPaciente', { pacienteId })     -> EDIÇÃO
 *
 * No modo edição, os dados são carregados do Firestore e o topo da tela
 * mostra avatar + nome (como no protótipo). No modo cadastro, os campos
 * começam vazios.
 */
export default function FormularioPacienteScreen({ navigation, route }: { navigation: any; route: any }) {
  const insets = useSafeAreaInsets();

  const pacienteId: string | undefined = route.params?.pacienteId;
  const modoEdicao = pacienteId !== undefined;

  const [carregando, setCarregando] = useState<boolean>(modoEdicao);
  const [salvando, setSalvando] = useState<boolean>(false);

  const [nomeCompleto, setNomeCompleto] = useState('');
  const [cpf, setCpf] = useState('');
  const [dataNascimento, setDataNascimento] = useState('');
  const [telefone, setTelefone] = useState('');
  const [email, setEmail] = useState('');
  const [genero, setGenero] = useState('');
  const [raca, setRaca] = useState('');
    // Responsável (obrigatório só para menores de 18 anos)
  const [responsavelId, setResponsavelId] = useState<string | null>(null);
  const [responsaveis, setResponsaveis] = useState<{ id: string; nome: string }[]>([]);
  const [abrirResponsavel, setAbrirResponsavel] = useState<boolean>(false);
  const [buscaResponsavel, setBuscaResponsavel] = useState<string>('');

  // Endereço (CEP + ViaCEP). Logradouro, bairro, cidade e UF vêm da ViaCEP (somente leitura);
  // o usuário digita só número e complemento.
  const [cep, setCep] = useState('');
  const [statusCep, setStatusCep] = useState<StatusCep>('vazio');
  const [logradouro, setLogradouro] = useState('');
  const [numero, setNumero] = useState('');
  const [complemento, setComplemento] = useState('');
  const [bairro, setBairro] = useState('');
  const [cidade, setCidade] = useState('');
  const [uf, setUf] = useState('');
  // Alguns CEPs (cidades pequenas, "CEP único") vêm sem logradouro/bairro: aí liberamos a digitação.
  const [logradouroEditavel, setLogradouroEditavel] = useState(false);
  const [bairroEditavel, setBairroEditavel] = useState(false);
  // Guarda o último CEP consultado, para ignorar respostas atrasadas se o usuário trocar o CEP no meio.
  const ultimoCepConsultado = useRef('');

    // Só na edição: endereço + coordenadas que o paciente já tinha salvas.
  const coordenadasSalvas = useRef<{ chave: string; lat: number; lng: number } | null>(null);

  // Só no modo edição: busca os dados atuais do paciente
  useEffect(() => {
    if (!pacienteId) return;

    async function carregar() {
      try {
        const snap = await getDoc(doc(db, 'pacientes', pacienteId as string));
        if (snap.exists()) {
          const dados: any = snap.data();
          setNomeCompleto(dados.nomeCompleto ?? '');
          setCpf(dados.cpf ?? '');
          setDataNascimento(dados.dataNascimento ?? '');
          setTelefone(dados.telefone ?? '');
          setEmail(dados.email ?? '');
          setGenero(dados.genero ?? '');
          setRaca(dados.raca ?? '');
          setResponsavelId(dados.responsavelId ?? null);

          // Endereço já salvo: preenche sem consultar a ViaCEP de novo.
          // Pacientes antigos (sem CEP) abrem com o campo vazio e precisam preencher para salvar.
          const cepSalvo = limparCep(dados.cep ?? '');
          if (cepSalvo.length === 8) {
            setCep(maskCEP(cepSalvo));
            setLogradouro(dados.logradouro ?? '');
            setNumero(dados.numero ?? '');
            setComplemento(dados.complemento ?? '');
            setBairro(dados.bairro ?? '');
            setCidade(dados.cidade ?? '');
            setUf(dados.uf ?? '');
            setLogradouroEditavel(!dados.logradouro);
            setBairroEditavel(!dados.bairro);
            setStatusCep('ok');
            ultimoCepConsultado.current = cepSalvo;
                        if (typeof dados.lat === 'number' && typeof dados.lng === 'number') {
              coordenadasSalvas.current = {
                chave: chaveEndereco({
                  logradouro: dados.logradouro ?? '',
                  numero: dados.numero ?? '',
                  bairro: dados.bairro ?? '',
                  cidade: dados.cidade ?? '',
                  uf: dados.uf ?? '',
                }),
                lat: dados.lat,
                lng: dados.lng,
              };
            }
          }

        } else {
          Alert.alert('Erro', 'Paciente não encontrado.');
          navigation.goBack();
        }
      } catch {
        Alert.alert('Erro', 'Não foi possível carregar os dados do paciente.');
        navigation.goBack();
      } finally {
        setCarregando(false);
      }
    }
    carregar();
  }, [pacienteId]);

    // Busca os responsáveis cadastrados na clínica para o seletor
  useEffect(() => {
    async function carregarResponsaveis() {
      const clinicaId = auth.currentUser?.uid;
      if (!clinicaId) return;
      try {
        const snap = await getDocs(
          query(collection(db, 'responsaveis'), where('clinicaId', '==', clinicaId)),
        );
        const lista = snap.docs.map((d) => ({ id: d.id, nome: (d.data() as any).nome ?? '(sem nome)' }));
        lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
        setResponsaveis(lista);
      } catch {
        Alert.alert('Erro', 'Não foi possível carregar os responsáveis.');
      }
    }
    carregarResponsaveis();
  }, []);

  function limparEndereco(): void {
    setLogradouro('');
    setBairro('');
    setCidade('');
    setUf('');
    setLogradouroEditavel(false);
    setBairroEditavel(false);
  }

  async function consultarCep(digitos: string): Promise<void> {
    ultimoCepConsultado.current = digitos;
    setStatusCep('buscando');
    try {
      const endereco = await buscarCep(digitos);
      if (ultimoCepConsultado.current !== digitos) return; // usuário já trocou o CEP

      if (!endereco) {
        limparEndereco();
        setStatusCep('naoEncontrado');
        return;
      }
      setLogradouro(endereco.logradouro);
      setBairro(endereco.bairro);
      setCidade(endereco.cidade);
      setUf(endereco.uf);
      setLogradouroEditavel(!endereco.logradouro);
      setBairroEditavel(!endereco.bairro);
      setStatusCep('ok');
    } catch {
      if (ultimoCepConsultado.current !== digitos) return;
      limparEndereco();
      setStatusCep('erroRede');
    }
  }

  function aoDigitarCep(texto: string): void {
    const mascarado = maskCEP(texto);
    const digitos = limparCep(mascarado);
    setCep(mascarado);

    if (digitos.length === 8) {
      // Só consulta se mudou (evita repetir a busca ao apagar e redigitar o mesmo dígito final)
      if (digitos !== ultimoCepConsultado.current || statusCep !== 'ok') consultarCep(digitos);
      return;
    }
    // CEP incompleto: apaga o endereço antigo para não salvar dados de outro CEP
    ultimoCepConsultado.current = '';
    limparEndereco();
    setStatusCep(digitos.length === 0 ? 'vazio' : 'incompleto');
  }

  const idade = calcularIdade(dataNascimento);
  const menorDeIdade = idade !== null && idade < 18;
  const faltaResponsavel = menorDeIdade && !responsavelId;
  const enderecoValido =
    statusCep === 'ok' && logradouro.trim().length > 0 && bairro.trim().length > 0 && cidade.length > 0 && uf.length > 0;

  // Só usado para deixar o botão SALVAR mais apagado enquanto o formulário não está pronto
  const formularioCompleto =
    nomeCompleto.trim().length > 0 && cpf.trim().length > 0 && idade !== null && !faltaResponsavel && enderecoValido;

  // Mensagem embaixo do campo CEP (só para erro de verdade; enquanto digita não mostra nada)
  const mensagemCep: string | null =
    statusCep === 'naoEncontrado' ? 'CEP não encontrado. Confira os números.'
    : statusCep === 'erroRede' ? 'Não foi possível consultar o CEP. Verifique a conexão.'
    : null;

  const responsavelSelecionado = responsaveis.find((r) => r.id === responsavelId) ?? null;
  const responsaveisFiltrados = responsaveis.filter((r) =>
    normalizar(r.nome).includes(normalizar(buscaResponsavel.trim())),
  );

  function iniciais(nome: string): string {
    return nome
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase();
  }

  async function salvar(): Promise<void> {
    if (nomeCompleto.trim().length === 0 || cpf.trim().length === 0) {
      Alert.alert('Atenção', 'Preencha ao menos o nome completo e o CPF.');
      return;
    }
    if (idade === null) {
      Alert.alert('Atenção', 'Informe uma data de nascimento válida (DD/MM/AAAA).');
      return;
    }
    if (menorDeIdade && !responsavelId) {
      Alert.alert('Responsável obrigatório', 'Pacientes menores de 18 anos precisam ter um responsável associado.');
      return;
    }
    if (statusCep === 'buscando') {
      Alert.alert('Aguarde', 'Ainda estamos consultando o CEP.');
      return;
    }
    if (statusCep !== 'ok') {
      const aviso =
        statusCep === 'vazio' ? 'Informe o CEP do paciente.'
        : statusCep === 'incompleto' ? 'O CEP deve ter 8 dígitos.'
        : mensagemCep ?? 'Informe um CEP válido.';
      Alert.alert('Endereço', aviso);
      return;
    }
    if (!enderecoValido) {
      Alert.alert('Endereço', 'Preencha o logradouro e o bairro.');
      return;
    }
    if (!auth.currentUser) return;

    setSalvando(true);
    try {
              // Coordenadas: calculadas só aqui, no salvamento. Se o endereço não mudou, reaproveita as já salvas.
        // Se a geocodificação falhar, salva mesmo assim com lat/lng null (o paciente só não entra no mapa).
        const endereco = { logradouro: logradouro.trim(), numero: numero.trim(), bairro: bairro.trim(), cidade, uf };
        const chave = chaveEndereco(endereco);
        const salvas = coordenadasSalvas.current;
        const coordenadas =
          salvas && salvas.chave === chave ? { lat: salvas.lat, lng: salvas.lng } : await coordenadasDoEndereco(endereco);
      
        const dados = {
        nomeCompleto: nomeCompleto.trim(),
        cpf,
        dataNascimento,
        telefone,
        email: email.trim(),
        genero,
        raca,
        responsavelId: responsavelId ?? null,
        // Endereço (contrato de dados do grupo)
        cep: limparCep(cep), // só os 8 dígitos, sem hífen
        logradouro: logradouro.trim(),
        numero: numero.trim(),
        complemento: complemento.trim(),
        bairro: bairro.trim(),
        cidade,
        uf,
        // INTEGRANTE 2: trocar pelo resultado de coordenadasDoEndereco(...) (src/lib/geocodificar.ts)
        lat: coordenadas?.lat ?? null,
        lng: coordenadas?.lng ?? null,
      };

      if (modoEdicao) {
        await updateDoc(doc(db, 'pacientes', pacienteId as string), dados);
      } else {
        await addDoc(collection(db, 'pacientes'), {
          clinicaId: auth.currentUser.uid,
          ...dados,
          criadoEm: serverTimestamp(),
        });
      }
      navigation.goBack();
    } catch {
      Alert.alert('Erro', modoEdicao ? 'Não foi possível salvar as alterações.' : 'Não foi possível cadastrar o paciente.');
    } finally {
      setSalvando(false);
    }
  }

  if (carregando) {
    return (
      <View style={[styles.container, styles.centralizado]}>
        <ActivityIndicator color={COR.botao} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Cabeçalho */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color={COR.escuro} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{modoEdicao ? 'Paciente' : 'Cadastrar Paciente'}</Text>
        <View style={styles.back} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* Avatar + nome (só na edição, como no protótipo) */}
        {modoEdicao && (
          <View style={styles.perfilTopo}>
            <View style={styles.avatar}>
              <Text style={styles.avatarTexto}>{iniciais(nomeCompleto)}</Text>
            </View>
            <Text style={styles.perfilNome}>{nomeCompleto}</Text>
          </View>
        )}

        <Campo label={modoEdicao ? 'Nome Completo' : 'Nome completo'}>
          <TextInput
            style={styles.input}
            placeholder="Ex: Maria Silva"
            placeholderTextColor={COR.desabilitado}
            value={nomeCompleto}
            onChangeText={setNomeCompleto}
          />
        </Campo>

        <Campo label="CPF">
          <TextInput
            style={styles.input}
            placeholder="000.000.000-00"
            placeholderTextColor={COR.desabilitado}
            keyboardType="number-pad"
            value={cpf}
            onChangeText={(v) => setCpf(maskCPF(v))}
          />
        </Campo>

        <Campo label={modoEdicao ? 'Data de Nascimento' : 'Data de nascimento'}>
          <View style={styles.inputComIcone}>
            <TextInput
              style={styles.inputFlex}
              placeholder="DD/MM/AAAA"
              placeholderTextColor={COR.desabilitado}
              keyboardType="number-pad"
              value={dataNascimento}
              onChangeText={(v) => setDataNascimento(maskDate(v))}
            />
            <Ionicons name="calendar-outline" size={20} color={COR.suave} />
          </View>
        </Campo>

        <Campo label="Telefone">
          <TextInput
            style={styles.input}
            placeholder="(00) 00000-0000"
            placeholderTextColor={COR.desabilitado}
            keyboardType="phone-pad"
            value={telefone}
            onChangeText={(v) => setTelefone(maskPhone(v))}
          />
        </Campo>

        <Campo label="E-mail">
          <TextInput
            style={styles.input}
            placeholder="exemplo@email.com"
            placeholderTextColor={COR.desabilitado}
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />
        </Campo>

        <Campo label="Gênero">
          <TextInput
            style={styles.input}
            placeholder="Ex: Feminino"
            placeholderTextColor={COR.desabilitado}
            value={genero}
            onChangeText={setGenero}
          />
        </Campo>

        <Campo label="Raça">
          <TextInput
            style={styles.input}
            placeholder="Ex: Branco"
            placeholderTextColor={COR.desabilitado}
            value={raca}
            onChangeText={setRaca}
          />
        </Campo>

        {/* ---------- Endereço (CEP + ViaCEP) ---------- */}
        <Campo label="CEP">
          <View style={[styles.inputComIcone, mensagemCep !== null && styles.inputErro]}>
            <TextInput
              style={styles.inputFlex}
              placeholder="00000-000"
              placeholderTextColor={COR.desabilitado}
              keyboardType="number-pad"
              maxLength={9}
              value={cep}
              onChangeText={aoDigitarCep}
            />
            {statusCep === 'buscando' && <ActivityIndicator size="small" color={COR.botao} />}
            {statusCep === 'ok' && <Ionicons name="checkmark-circle" size={20} color={COR.botao} />}
            {statusCep === 'erroRede' && (
              <TouchableOpacity onPress={() => consultarCep(limparCep(cep))} hitSlop={10}>
                <Ionicons name="refresh" size={20} color={COR.suave} />
              </TouchableOpacity>
            )}
          </View>
          {mensagemCep !== null && <Text style={styles.erroTexto}>{mensagemCep}</Text>}
        </Campo>

        <Campo label="Logradouro">
          <TextInput
            style={[styles.input, !logradouroEditavel && styles.inputLeitura]}
            placeholder={logradouroEditavel ? 'Ex: Rua das Flores' : 'Preenchido pelo CEP'}
            placeholderTextColor={COR.desabilitado}
            editable={logradouroEditavel}
            value={logradouro}
            onChangeText={setLogradouro}
          />
        </Campo>

        <View style={styles.linha}>
          <View style={{ flex: 1 }}>
            <Campo label="Número">
              <TextInput
                style={styles.input}
                placeholder="Ex: 123 ou S/N"
                placeholderTextColor={COR.desabilitado}
                value={numero}
                onChangeText={setNumero}
              />
            </Campo>
          </View>
          <View style={{ flex: 1.4 }}>
            <Campo label="Complemento">
              <TextInput
                style={styles.input}
                placeholder="Ex: Apto 101"
                placeholderTextColor={COR.desabilitado}
                value={complemento}
                onChangeText={setComplemento}
              />
            </Campo>
          </View>
        </View>

        <Campo label="Bairro">
          <TextInput
            style={[styles.input, !bairroEditavel && styles.inputLeitura]}
            placeholder={bairroEditavel ? 'Digite o bairro' : 'Preenchido pelo CEP'}
            placeholderTextColor={COR.desabilitado}
            editable={bairroEditavel}
            value={bairro}
            onChangeText={setBairro}
          />
        </Campo>

        <View style={styles.linha}>
          <View style={{ flex: 3 }}>
            <Campo label="Cidade">
              <TextInput
                style={[styles.input, styles.inputLeitura]}
                placeholder="Preenchido pelo CEP"
                placeholderTextColor={COR.desabilitado}
                editable={false}
                value={cidade}
              />
            </Campo>
          </View>
          <View style={{ flex: 1 }}>
            <Campo label="UF">
              <TextInput
                style={[styles.input, styles.inputLeitura]}
                placeholder="UF"
                placeholderTextColor={COR.desabilitado}
                editable={false}
                value={uf}
              />
            </Campo>
          </View>
        </View>

        <Campo label={menorDeIdade ? 'Responsável (obrigatório)' : 'Responsável (opcional)'}>
          <TouchableOpacity
            style={[styles.inputComIcone, faltaResponsavel && styles.inputErro]}
            onPress={() => setAbrirResponsavel(!abrirResponsavel)}
          >
            <Text
              style={[styles.inputFlex, !responsavelSelecionado && { color: COR.desabilitado }]}
              numberOfLines={1}
            >
              {responsavelSelecionado ? responsavelSelecionado.nome : 'Selecionar responsável'}
            </Text>
            <Ionicons name="chevron-down" size={20} color={COR.suave} />
          </TouchableOpacity>

          {abrirResponsavel && (
            <View style={styles.painel}>
              <TextInput
                style={styles.painelBusca}
                placeholder="Digite o nome"
                placeholderTextColor={COR.desabilitado}
                value={buscaResponsavel}
                onChangeText={setBuscaResponsavel}
              />
              <ScrollView style={{ maxHeight: 200 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                {!menorDeIdade && responsavelSelecionado && (
                  <TouchableOpacity
                    style={styles.painelItem}
                    onPress={() => {
                      setResponsavelId(null);
                      setAbrirResponsavel(false);
                      setBuscaResponsavel('');
                    }}
                  >
                    <Text style={[styles.painelItemTexto, { color: COR.suave }]}>Remover responsável</Text>
                  </TouchableOpacity>
                )}
                {responsaveisFiltrados.length === 0 ? (
                  <Text style={styles.vazio}>
                    {responsaveis.length === 0 ? 'Nenhum responsável cadastrado.' : 'Nenhum responsável encontrado.'}
                  </Text>
                ) : (
                  responsaveisFiltrados.map((r) => (
                    <TouchableOpacity
                      key={r.id}
                      style={styles.painelItem}
                      onPress={() => {
                        setResponsavelId(r.id);
                        setAbrirResponsavel(false);
                        setBuscaResponsavel('');
                      }}
                    >
                      <Text style={styles.painelItemTexto}>{r.nome}</Text>
                    </TouchableOpacity>
                  ))
                )}
              </ScrollView>
            </View>
          )}

          {faltaResponsavel && (
            <Text style={styles.erroTexto}>Paciente menor de 18 anos: selecione um responsável.</Text>
          )}
        </Campo>
      </ScrollView>

      {/* Botão fixo no rodapé */}
      <View style={[styles.rodape, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <TouchableOpacity
          style={[styles.botao, (!formularioCompleto || salvando) && { opacity: 0.55 }]}
          onPress={salvar}
          disabled={salvando}
        >
          {salvando ? <ActivityIndicator color="#fff" /> : <Text style={styles.botaoTexto}>SALVAR</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ marginBottom: 4 }}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COR.fundo },
  centralizado: { alignItems: 'center', justifyContent: 'center' },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: '#FFFFFF' },
  back: { width: 32 },
  headerTitle: { fontSize: 20, fontWeight: '700', color: COR.escuro },

  scroll: { padding: 20, paddingBottom: 32 },

  perfilTopo: { alignItems: 'center', marginBottom: 12 },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#D3E4FE',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  avatarTexto: { fontWeight: '700', fontSize: 20, color: COR.escuro },
  perfilNome: { fontSize: 18, fontWeight: '700', color: COR.texto },

  label: { fontSize: 14, color: COR.texto, marginTop: 20, marginBottom: 8 },

  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COR.borda,
    borderRadius: 12,
    paddingHorizontal: 16,
    minHeight: 56,
    fontSize: 16,
    color: COR.texto,
  },
  inputComIcone: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COR.borda,
    borderRadius: 12,
    paddingHorizontal: 16,
    minHeight: 56,
  },
  inputFlex: { flex: 1, fontSize: 16, color: COR.texto },
  inputErro: { borderColor: '#BA1A1A' },
  inputLeitura: { backgroundColor: '#EEF1F3', color: COR.suave },
  linha: { flexDirection: 'row', gap: 12 },
  erroTexto: { color: '#BA1A1A', fontSize: 12, marginTop: 6 },

  painel: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COR.borda, borderRadius: 12, marginTop: 6, overflow: 'hidden' },
  painelBusca: { padding: 14, fontSize: 16, color: COR.texto, borderBottomWidth: 1, borderBottomColor: '#E5EAEC' },
  painelItem: { paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#F0F3F4' },
  painelItemTexto: { fontSize: 16, color: COR.texto },
  vazio: { padding: 16, color: COR.suave, textAlign: 'center' },

  rodape: { paddingHorizontal: 20, paddingTop: 14, backgroundColor: COR.fundo, borderTopWidth: 1, borderTopColor: COR.borda },
  botao: { backgroundColor: COR.botao, borderRadius: 12, height: 56, alignItems: 'center', justifyContent: 'center' },
  botaoTexto: { color: '#FFFFFF', fontWeight: '700', fontSize: 14, letterSpacing: 0.6 },
});