import { View, ScrollView, Text, TextInput, TouchableOpacity, Modal, FlatList, Alert, Image} from 'react-native';
import React, {useState, useEffect} from 'react';
import { estilos } from './estilo_laudo';
import { Ionicons, MaterialCommunityIcons, Feather } from '@expo/vector-icons';
import { useFonts, Manrope_400Regular, Manrope_700Bold } from '@expo-google-fonts/manrope';
import * as DocumentPicker from 'expo-document-picker';
import * as mascaras from '../../utils/masks';
import { auth, db } from '../../lib/firebase';
import { collection, addDoc, serverTimestamp, query, where, getDocs } from 'firebase/firestore';
import { enviarArquivo, apagarArquivo, nomeSeguro } from '../../lib/supabase';
import * as ImagePicker from 'expo-image-picker';
import {
    ArquivoEscolhido, ArquivoLaudo, LIMITE_ARQUIVOS,
} from '../../lib/arquivosLaudo';

type Item = { id: string; nome: string; especialidade?: string};


export default function LaudoAddScreen({ navigation }: {navigation: any}){

    useFonts({ Manrope_400Regular, Manrope_700Bold });

    const clinicaID = auth.currentUser?.uid;
    const [salvando, setSalvando] = useState(false);
    
    const [pacientes, setPacientes] = useState<Item[]>([]);
    const [medicos, setMedicos] = useState<Item[]>([]);
    const [pacienteSel, setPacienteSel] = useState<Item | null>(null);
    const [medicoSel, setMedicoSel] = useState<Item | null>(null);
    const [seletor, setSeletor] = useState<'paciente' | 'medico' | null>(null);
    const [busca, setBusca] = useState('');
    const [tipo_exame, setTipoexame] = useState('');
    const [data_exame, setDataexame] = useState('');
    const [observacoes_adicionais, setObsadicional] = useState('');
    const [arquivos, setArquivos] = useState<ArquivoEscolhido[]>([]);
    const [progresso, setProgresso] = useState('');

function adicionarArquivos(novos: ArquivoEscolhido[]) {
    const vagas = LIMITE_ARQUIVOS - arquivos.length;
    if (vagas <= 0) {
        alert(`Limite de ${LIMITE_ARQUIVOS} arquivos por laudo.`);
        return;
    }
    if (novos.length > vagas) {
        alert(`Limite de ${LIMITE_ARQUIVOS} arquivos por laudo. Só os ${vagas} primeiros foram adicionados.`);
    }
    setArquivos((atuais) => [...atuais, ...novos.slice(0, vagas)]);
}

function removerArquivo(indice: number) {
    setArquivos((atuais) => atuais.filter((_, i) => i !== indice));
}

async function escolherImagens() {
    const vagas = LIMITE_ARQUIVOS - arquivos.length;
    if (vagas <= 0) {
        alert(`Limite de ${LIMITE_ARQUIVOS} arquivos por laudo.`);
        return;
    }
    const resultado = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: vagas,
    });
    if (resultado.canceled) return;

    console.log('Imagens devolvidas pelo seletor:', resultado.assets.length);

    adicionarArquivos(
        resultado.assets.map((a, i) => ({
            uri: a.uri,
            name: a.fileName ?? `imagem_${Date.now()}_${i}.jpg`,
            mimeType: a.mimeType ?? 'image/jpeg',
            size: a.fileSize ?? null,
            tipo: 'imagem' as const,
        }))
    );
}

async function escolherPdfs() {
    const resultado = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        multiple: true,
        copyToCacheDirectory: false,
    });
    if (resultado.canceled) return;

    adicionarArquivos(
        resultado.assets.map((a) => ({
            uri: a.uri,
            name: a.name,
            mimeType: a.mimeType ?? 'application/pdf',
            size: a.size ?? null,
            tipo: 'pdf' as const,
        }))
    );
}

function escolherArquivo() {
    Alert.alert('Adicionar arquivos', 'O que você quer anexar?', [
        { text: 'Imagens da galeria', onPress: escolherImagens },
        { text: 'Arquivo PDF', onPress: escolherPdfs },
        { text: 'Cancelar', style: 'cancel' },
    ]);
}

async function salvar() {
    if (!clinicaID) {
        alert('Não foi possível identificar a clínica.');
        return;
    }
    if (!pacienteSel || !tipo_exame || !medicoSel) {
        alert('Preencha todos os campos obrigatórios!');
        return;
    }

    if (!mascaras.isValidDate(data_exame)) {
        alert('Digite uma data válida (dd/mm/aaaa).');
        return;
    }

    const [dia, mes, ano] = data_exame.split('/').map(Number);

    setSalvando(true);

    const enviados: ArquivoLaudo[] = [];
    let laudoSalvo = false;

    try {
        for (let i = 0; i < arquivos.length; i++) {
            const a = arquivos[i];
            setProgresso(`ENVIANDO ${i + 1} DE ${arquivos.length}...`);
            const caminho = `clinicas/${clinicaID}/laudos/${Date.now()}_${i}_${nomeSeguro(a.name)}`;
            await enviarArquivo(caminho, a.uri, a.mimeType);
            enviados.push({ caminho, nome: a.name, tipo: a.tipo });
        }

        setProgresso('SALVANDO LAUDO...');
        const primeiro = arquivos[0] ?? null;

        await addDoc(collection(db, 'clinicas', clinicaID, 'laudos'), {
            pacienteId: pacienteSel.id,
            pacienteNome: pacienteSel.nome,
            medicoId: medicoSel.id,
            medicoNome: medicoSel.nome,
            medicoEspecialidade: medicoSel.especialidade ?? '',
            tipoExame: tipo_exame,
            dataExame: new Date(ano, mes - 1, dia),
            observacoes: observacoes_adicionais,
            // Formato novo (contrato do PDF)
            arquivos: enviados,
            // Campos antigos, mantidos com o primeiro arquivo para a listagem atual continuar funcionando
            nomeArquivo: primeiro?.name ?? null,
            arquivoUrl: null,
            arquivoCaminho: enviados[0]?.caminho ?? null,
            arquivoTamanho: primeiro?.size ?? null,
            arquivoTipo: primeiro?.mimeType ?? null,
            arquivoStorage: primeiro ? 'supabase' : null,
            criadoEm: serverTimestamp(),
        });
        laudoSalvo = true;

        alert('Laudo salvo com sucesso!');
        navigation.goBack();
    } catch (erro) {
        console.log(erro);
        // Se o laudo não chegou a ser salvo, apaga o que já subiu para não deixar arquivo solto no Supabase
        if (!laudoSalvo) {
            for (const e of enviados) {
                try {
                    await apagarArquivo(e.caminho as string);
                } catch (e2) {
                    console.log('Não foi possível limpar arquivo enviado', e2);
                }
            }
        }
        alert('Erro ao salvar o laudo. Seus arquivos continuam na lista, tente novamente.');
    } finally {
        setSalvando(false);
        setProgresso('');
    }
}

useEffect(() => {
    async function carregar() {
        if (!clinicaID) return;
        try {
            const qMed = query(collection(db, 'medicos'), where('clinicaId', '==', clinicaID));
            const snapMed = await getDocs(qMed);
            setMedicos(
                snapMed.docs
                    .map((d) => ({
                        id: d.id,
                        nome: (d.data().nome ?? '') as string,
                        especialidade: d.data().especialidade as string,
                    }))
                    .sort((a, b) => a.nome.localeCompare(b.nome))
            );

            const qPac = query(collection(db, 'pacientes'), where('clinicaId', '==', clinicaID));
            const snapPac = await getDocs(qPac);
            setPacientes(
               snapPac.docs
                    .map((d) => ({ id: d.id, nome: (d.data().nomeCompleto ?? '') as string }))
                    .sort((a, b) => a.nome.localeCompare(b.nome)) 
            );
        } catch (erro) {
            console.log(erro);
            alert('Não foi possível carregar pacientes e médicos.');
        }
    }
    carregar();
}, []);

function escolher(item: Item) {
    if (seletor === 'paciente') setPacienteSel(item);
    if (seletor === 'medico') setMedicoSel(item);
    fecharSeletor();
}

function fecharSeletor() {
    setSeletor(null);
    setBusca('');
}

const lista = seletor === 'paciente' ? pacientes : medicos;
const listaFiltrada = lista.filter((i) =>
    i.nome.toLowerCase().includes(busca.toLowerCase())
);
    
    return (
        <View style={estilos.container}>
            <View style={estilos.header}>
                <TouchableOpacity onPress={() => navigation.goBack()}>
                    <Ionicons name="arrow-back" size={24} color='#40484B' />
                </TouchableOpacity>
                <Text style={estilos.headerTitle}>Novo Laudo/Exame</Text>

            </View>
            <ScrollView style={estilos.MidBox}>
                <View style={estilos.BackGroundBox}>
                    <Text>Paciente</Text>
                        <TouchableOpacity style={estilos.InputBoxes} onPress={() => setSeletor('paciente')}>
                            <Ionicons style={estilos.icon} name="search" size={22} color='#70787B' />
                            <Text style={[estilos.inputText, { color: pacienteSel ? '#0B1C30' : '#6B7280' }]}>
                                {pacienteSel?.nome ?? 'Buscar paciente...'}
                            </Text>
                        </TouchableOpacity>
                    <Text>Tipo de Exame</Text>
                    <View style={estilos.InputBoxes}>
                        <TextInput 
                            style={estilos.inputText}
                            value={tipo_exame}
                            onChangeText={setTipoexame}
                            placeholder='Ex: Raio-X, Hemograma...'
                            placeholderTextColor='#6B7280'
                        >
                        </TextInput>
                    </View>
                    <Text>Médico Responsável</Text>
                        <TouchableOpacity
                            style={[estilos.InputBoxes, { paddingRight: 10 }]}
                            onPress={() => setSeletor('medico')}
                        >
                            <Text style={[estilos.inputText, { color: medicoSel ? '#0B1C30' : '#6B7280' }]}>
                                {medicoSel?.nome ?? 'Selecione o médico'}
                            </Text>
                            <Ionicons name="chevron-down" size={20} color="#70787B" />
                        </TouchableOpacity>
                    <Text>Data do Exame</Text>
                    <View style={estilos.InputBoxes}>
                        <TextInput
                            style={estilos.inputText}
                            value={data_exame}
                            onChangeText={(texto) => setDataexame(mascaras.maskDate(texto))}
                            placeholder='dd/mm/aaaa'
                            placeholderTextColor='#6B7280'
                            keyboardType='numeric'
                            maxLength={10}
                        ></TextInput>
                    </View> 
                    <Text>Anexar Laudo (PDF/Imagem)</Text>
                    <TouchableOpacity style={estilos.uploadBox} onPress={escolherArquivo} disabled={salvando}>
                        <View style={estilos.Circle}>
                            <Feather name="upload" size={22} color="#004D5B" />
                        </View>
                        <Text style={estilos.uploadTitle}>Toque para adicionar arquivos </Text>
                        <Text style={estilos.uploadSub} numberOfLines={1}>
                            {arquivos.length} de {LIMITE_ARQUIVOS} arquivos selecionados
                        </Text>
                    </TouchableOpacity>                    
                    {arquivos.map((a, indice) => (
                        <View key={`${a.uri}-${indice}`} style={estilos.anexoItem}>
                            {a.tipo === 'imagem' ? (
                                <Image source={{ uri: a.uri }} style={estilos.anexoMiniatura} />
                            ) : (
                                <View style={estilos.anexoPdfIcone}>
                                    <MaterialCommunityIcons name="file-pdf-box" size={28} color="#BA1A1A" />
                                </View>
                            )}
                            <View style={{ flex: 1 }}>
                                <Text style={estilos.arquivoNome} numberOfLines={1}>{a.name}</Text>
                                <Text style={estilos.arquivoInfo}>{a.tipo === 'pdf' ? 'PDF' : 'Imagem'}</Text>
                            </View>
                            <TouchableOpacity
                                style={estilos.anexoRemover}
                                onPress={() => removerArquivo(indice)}
                                disabled={salvando}
                            >
                                <Ionicons name="close-circle" size={24} color="#BA1A1A" />
                            </TouchableOpacity>
                        </View>
                    ))}                    
                    <Text>Observações Adicionais</Text>
                    <View style={estilos.AdditionalNotes}
                    >
                        <TextInput
                        style={estilos.inputText}
                        value={observacoes_adicionais}
                        onChangeText={setObsadicional}
                        multiline
                        placeholder='Digite observações relevantes...'
                        placeholderTextColor='#6B7280'
                    ></TextInput>
                    </View>

                </View>
            </ScrollView>

            <View style={estilos.BottomBox}>
                    <TouchableOpacity
                        style={[estilos.SaveButton, salvando && { opacity: 0.6 }]}
                        onPress={salvar}
                        disabled={salvando}
                    >
                        <Text style={estilos.SaveButtonText}>{salvando ? (progresso || 'SALVANDO...') : 'SALVAR'}</Text>
                    </TouchableOpacity>
                
                </View>

                    <Modal visible={seletor !== null} transparent animationType="slide" onRequestClose={fecharSeletor}>
                        <TouchableOpacity style={estilos.modalOverlay} activeOpacity={1} onPress={fecharSeletor}>
                            <View style={estilos.modalSheet} onStartShouldSetResponder={() => true}>
                                <Text style={estilos.modalTitle}>
                                    {seletor === 'paciente' ? 'Selecione o paciente' : 'Selecione o médico'}
                                </Text>

                                <View style={estilos.InputBoxes}>
                                    <Ionicons style={estilos.icon} name="search" size={20} color='#70787B' />
                                    <TextInput
                                        style={estilos.inputText}
                                        value={busca}
                                        onChangeText={setBusca}
                                        placeholder="Digite o nome..."
                                        placeholderTextColor="#6B7280"
                                    />
                                </View>

                                <FlatList
                                    data={listaFiltrada}
                                    keyExtractor={(item) => item.id}
                                    keyboardShouldPersistTaps="handled"
                                    ListEmptyComponent={
                                        <Text style={estilos.modalVazio}>Nenhum resultado encontrado.</Text>
                                    }
                                    renderItem={({ item }) => (
                                        <TouchableOpacity style={estilos.modalItem} onPress={() => escolher(item)}>
                                            <Text style={estilos.modalItemText}>{item.nome}</Text>
                                            {item.especialidade ? (
                                                <Text style={estilos.modalItemSub}>{item.especialidade}</Text>
                                            ) : null}
                                        </TouchableOpacity>
                                    )}
                                />
                            </View>
                        </TouchableOpacity>
                    </Modal>
        </View>
    )
}