import {
    View, ScrollView, Text, TextInput, TouchableOpacity, Modal, FlatList, ActivityIndicator, Alert, Image,
} from 'react-native';

import React, { useState, useEffect } from 'react';
import { estilos } from './estilo_laudo';
import { Ionicons, MaterialCommunityIcons, Feather } from '@expo/vector-icons';
import { useFonts, Manrope_400Regular, Manrope_700Bold } from '@expo-google-fonts/manrope';
import * as DocumentPicker from 'expo-document-picker';
import * as mascaras from '../../utils/masks';
import { auth, db, storage } from '../../lib/firebase';
import {
    collection, doc, getDoc, getDocs, updateDoc, serverTimestamp, query, where,
} from 'firebase/firestore';
import { ref, deleteObject } from 'firebase/storage';
import { enviarArquivo, apagarArquivo, nomeSeguro } from '../../lib/supabase';
import * as ImagePicker from 'expo-image-picker';
import {
    ArquivoEscolhido, ArquivoLaudo, LIMITE_ARQUIVOS, normalizarArquivos,
} from '../../lib/arquivosLaudo';
import VisualizadorLaudo from '../../components/VisualizadorLaudo';

type Item = { id: string; nome: string; especialidade?: string };


export default function LaudoEditScreen({ navigation, route }: { navigation: any; route: any }) {
    const [fontsLoaded] = useFonts({ Manrope_400Regular, Manrope_700Bold });

    const clinicaID = auth.currentUser?.uid;
    const laudoId: string | undefined = route.params?.laudoId;

    const [carregando, setCarregando] = useState(true);
    const [salvando, setSalvando] = useState(false);

    const [pacientes, setPacientes] = useState<Item[]>([]);
    const [medicos, setMedicos] = useState<Item[]>([]);
    const [pacienteSel, setPacienteSel] = useState<Item | null>(null);
    const [medicoSel, setMedicoSel] = useState<Item | null>(null);
    const [seletor, setSeletor] = useState<'paciente' | 'medico' | null>(null);
    const [busca, setBusca] = useState('');

    const [tipoExame, setTipoExame] = useState('');
    const [dataExame, setDataExame] = useState('');
    const [observacoes, setObservacoes] = useState('');

    const [anexos, setAnexos] = useState<ArquivoLaudo[]>([]);
    const [novos, setNovos] = useState<ArquivoEscolhido[]>([]);
    const [removidos, setRemovidos] = useState<ArquivoLaudo[]>([]);
    const [progresso, setProgresso] = useState('');
    const [visualizando, setVisualizando] = useState<ArquivoLaudo[] | null>(null);

    useEffect(() => {
        async function carregar() {
            if (!clinicaID || !laudoId) return;
            try {
                const snap = await getDoc(doc(db, 'clinicas', clinicaID, 'laudos', laudoId));
                if (!snap.exists()) {
                    alert('Laudo não encontrado.');
                    navigation.goBack();
                    return;
                }
                const d = snap.data();

                setPacienteSel({ id: d.pacienteId, nome: d.pacienteNome });
                setMedicoSel({
                    id: d.medicoId,
                    nome: d.medicoNome,
                    especialidade: d.medicoEspecialidade ?? '',
                });
                setTipoExame(d.tipoExame ?? '');
                setObservacoes(d.observacoes ?? '');

                const data = d.dataExame?.toDate?.();
                if (data) {
                    const dd = String(data.getDate()).padStart(2, '0');
                    const mm = String(data.getMonth() + 1).padStart(2, '0');
                    setDataExame(`${dd}/${mm}/${data.getFullYear()}`);
                }

                // Laudos novos têm "arquivos"; laudos antigos (um arquivo só) são convertidos
                setAnexos(normalizarArquivos(d));          

                const snapMed = await getDocs(
                    query(collection(db, 'medicos'), where('clinicaId', '==', clinicaID))
                );
                setMedicos(
                    snapMed.docs
                        .map((m) => ({
                            id: m.id,
                            nome: (m.data().nome ?? '') as string,
                            especialidade: m.data().especialidade as string,
                        }))
                        .sort((a, b) => a.nome.localeCompare(b.nome))
                );

                const snapPac = await getDocs(
                    query(collection(db, 'pacientes'), where('clinicaId', '==', clinicaID))
                );
                setPacientes(
                    snapPac.docs
                        .map((p) => ({ id: p.id, nome: (p.data().nomeCompleto ?? '') as string }))
                        .sort((a, b) => a.nome.localeCompare(b.nome))
                );
            } catch (erro) {
                console.log(erro);
                alert('Não foi possível carregar o laudo.');
                navigation.goBack();
            } finally {
                setCarregando(false);
            }
        }
        carregar();
    }, []);

    function adicionarArquivos(lote: ArquivoEscolhido[]) {
        const vagas = LIMITE_ARQUIVOS - anexos.length - novos.length;
        if (vagas <= 0) {
            alert(`Limite de ${LIMITE_ARQUIVOS} arquivos por laudo.`);
            return;
        }
        if (lote.length > vagas) {
            alert(`Limite de ${LIMITE_ARQUIVOS} arquivos por laudo. Só os ${vagas} primeiros foram adicionados.`);
        }
        setNovos((atuais) => [...atuais, ...lote.slice(0, vagas)]);
    }

    function removerNovo(indice: number) {
        setNovos((atuais) => atuais.filter((_, i) => i !== indice));
    }

    // Só marca para apagar; o arquivo é apagado de verdade ao salvar
    function removerAnexo(indice: number) {
        const alvo = anexos[indice];
        setAnexos((atuais) => atuais.filter((_, i) => i !== indice));
        setRemovidos((atuais) => [...atuais, alvo]);
    }

    async function escolherImagens() {
        const vagas = LIMITE_ARQUIVOS - anexos.length - novos.length;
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

    // Abre o anexo no visualizador do próprio app (sem navegador).
    // O arquivo tocado vem primeiro, e dá para deslizar para os outros.
    function visualizar(a: ArquivoLaudo) {
        setVisualizando([a, ...anexos.filter((x) => x !== a)]);    
    }

    async function apagarDoStorage(a: ArquivoLaudo) {
        if (!a.caminho) return;
        if (a.storage === 'supabase') {
            await apagarArquivo(a.caminho);
        } else {
            await deleteObject(ref(storage, a.caminho));
        }
    }    

    function fecharSeletor() {
        setSeletor(null);
        setBusca('');
    }

    function escolher(item: Item) {
        if (seletor === 'paciente') setPacienteSel(item);
        if (seletor === 'medico') setMedicoSel(item);
        fecharSeletor();
    }

    const lista = seletor === 'paciente' ? pacientes : medicos;
    const listaFiltrada = lista.filter((i) =>
        i.nome.toLowerCase().includes(busca.toLowerCase())
    );

    async function salvar() {
        if (!clinicaID || !laudoId) {
            alert('Não foi possível identificar a clínica.');
            return;
        }
        if (!pacienteSel || !tipoExame.trim() || !medicoSel) {
            alert('Preencha todos os campos obrigatórios!');
            return;
        }
        if (!mascaras.isValidDate(dataExame)) {
            alert('Digite uma data válida (dd/mm/aaaa).');
            return;
        }

        const [dia, mes, ano] = dataExame.split('/').map(Number);

        setSalvando(true);

        const enviados: ArquivoLaudo[] = [];
        let laudoAtualizado = false;

        try {
            for (let i = 0; i < novos.length; i++) {
                const a = novos[i];
                setProgresso(`ENVIANDO ${i + 1} DE ${novos.length}...`);
                const caminho = `clinicas/${clinicaID}/laudos/${Date.now()}_${i}_${nomeSeguro(a.name)}`;
                await enviarArquivo(caminho, a.uri, a.mimeType);
                enviados.push({ caminho, nome: a.name, tipo: a.tipo });
            }

            setProgresso('SALVANDO LAUDO...');
            const listaFinal = [...anexos, ...enviados];
            const primeiro = listaFinal[0] ?? null;

            await updateDoc(doc(db, 'clinicas', clinicaID, 'laudos', laudoId), {
                pacienteId: pacienteSel.id,
                pacienteNome: pacienteSel.nome,
                medicoId: medicoSel.id,
                medicoNome: medicoSel.nome,
                medicoEspecialidade: medicoSel.especialidade ?? '',
                tipoExame: tipoExame.trim(),
                dataExame: new Date(ano, mes - 1, dia),
                observacoes,
                // Formato novo (contrato do PDF)
                arquivos: listaFinal,
                // Campos antigos, mantidos com o primeiro arquivo para a listagem atual continuar funcionando
                nomeArquivo: primeiro?.nome ?? null,
                arquivoUrl: primeiro?.url ?? null,
                arquivoCaminho: primeiro?.caminho ?? null,
                arquivoTamanho: null,
                arquivoTipo: null,
                arquivoStorage: primeiro ? (primeiro.storage ?? 'supabase') : null,
                atualizadoEm: serverTimestamp(),
            });
            laudoAtualizado = true;

            // Só agora apaga os removidos; se falhar, o laudo já está salvo e segue em frente
            for (const r of removidos) {
                try {
                    await apagarDoStorage(r);
                } catch (e) {
                    console.log('Não foi possível apagar o arquivo removido', e);
                }
            }

            alert('Laudo atualizado com sucesso!');
            navigation.goBack();
        } catch (erro) {
            console.log(erro);
            // Se o laudo não foi atualizado, apaga o que já subiu para não deixar arquivo solto
            if (!laudoAtualizado) {
                for (const e of enviados) {
                    try {
                        await apagarArquivo(e.caminho as string);
                    } catch (e2) {
                        console.log('Não foi possível limpar arquivo enviado', e2);
                    }
                }
            }
            alert('Erro ao atualizar o laudo. Seus arquivos continuam na lista, tente novamente.');
        } finally {
            setSalvando(false);
            setProgresso('');
        }
    }    

    if (!fontsLoaded) return null;

    if (carregando) {
        return (
            <View style={[estilos.container, { justifyContent: 'center' }]}>
                <ActivityIndicator size="large" color="#006A66" />
            </View>
        );
    }

    return (
        <View style={estilos.container}>
            <View style={estilos.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} disabled={salvando}>
                    <Ionicons name="arrow-back" size={24} color="#40484B" />
                </TouchableOpacity>
                <Text style={estilos.headerTitle}>Laudo/Exame</Text>
            </View>

            <ScrollView
                style={estilos.MidBox}
                contentContainerStyle={{ paddingTop: 16, paddingBottom: 24 }}
                keyboardShouldPersistTaps="handled"
            >
                <View style={estilos.cardCampo}>
                    <Text style={estilos.labelCampo}>TIPO DE EXAME</Text>
                    <TextInput
                        style={estilos.valorCampo}
                        value={tipoExame}
                        onChangeText={setTipoExame}
                        placeholder="Ex: Raio-X, Hemograma..."
                        placeholderTextColor="#6B7280"
                    />
                </View>

                <TouchableOpacity style={estilos.cardCampo} onPress={() => setSeletor('paciente')}>
                    <Text style={estilos.labelCampo}>PACIENTE</Text>
                    <View style={estilos.linhaPaciente}>
                        <View style={estilos.avatar}>
                            <Text style={estilos.avatarTexto}>
                                {mascaras.getInitials(pacienteSel?.nome ?? '')}
                            </Text>
                        </View>
                        <Text style={[estilos.valorCampo, { flex: 1 }]}>{pacienteSel?.nome}</Text>
                        <Ionicons name="chevron-down" size={20} color="#70787B" />
                    </View>
                </TouchableOpacity>

                <TouchableOpacity style={estilos.cardCampo} onPress={() => setSeletor('medico')}>
                    <Text style={estilos.labelCampo}>MÉDICO RESPONSÁVEL</Text>
                    <View style={estilos.linhaPaciente}>
                        <Text style={[estilos.valorCampo, { flex: 1 }]}>{medicoSel?.nome}</Text>
                        <Ionicons name="chevron-down" size={20} color="#70787B" />
                    </View>
                </TouchableOpacity>

                <View style={estilos.cardCampo}>
                    <Text style={estilos.labelCampo}>DATA DO EXAME</Text>
                    <TextInput
                        style={estilos.valorCampo}
                        value={dataExame}
                        onChangeText={(t) => setDataExame(mascaras.maskDate(t))}
                        placeholder="dd/mm/aaaa"
                        placeholderTextColor="#6B7280"
                        keyboardType="numeric"
                        maxLength={10}
                    />
                </View>

                <Text style={estilos.tituloSecao}>ARQUIVOS ANEXOS</Text>
                <View style={estilos.cardCampo}>
                    {anexos.length === 0 && novos.length === 0 && (
                        <Text style={estilos.arquivoInfo}>Nenhum arquivo anexado.</Text>
                    )}

                    {anexos.map((a, indice) => (
                        <View key={`${a.caminho}-${indice}`} style={estilos.anexoItem}>
                            <View style={estilos.arquivoIcone}>
                                <MaterialCommunityIcons
                                    name={a.tipo === 'pdf' ? 'file-pdf-box' : 'file-image-outline'}
                                    size={28}
                                    color="#BA1A1A"
                                />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={estilos.arquivoNome} numberOfLines={1}>{a.nome}</Text>
                                <Text style={estilos.arquivoInfo}>{a.tipo === 'pdf' ? 'PDF' : 'Imagem'}</Text>
                            </View>
                            <TouchableOpacity
                                style={estilos.anexoRemover}
                                onPress={() => visualizar(a)}
                                disabled={salvando}
                            >
                                <Feather name="eye" size={20} color="#006A66" />
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={estilos.anexoRemover}
                                onPress={() => removerAnexo(indice)}
                                disabled={salvando}
                            >
                                <Ionicons name="close-circle" size={24} color="#BA1A1A" />
                            </TouchableOpacity>
                        </View>
                    ))}

                    {novos.map((a, indice) => (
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
                                <Text style={estilos.arquivoInfo}>Novo — será enviado ao salvar</Text>
                            </View>
                            <TouchableOpacity
                                style={estilos.anexoRemover}
                                onPress={() => removerNovo(indice)}
                                disabled={salvando}
                            >
                                <Ionicons name="close-circle" size={24} color="#BA1A1A" />
                            </TouchableOpacity>
                        </View>
                    ))}

                    <TouchableOpacity style={estilos.botaoTrocar} onPress={escolherArquivo} disabled={salvando}>
                        <Text style={estilos.botaoTrocarTexto}>
                            Adicionar arquivos ({anexos.length + novos.length} de {LIMITE_ARQUIVOS})
                        </Text>
                    </TouchableOpacity>
                </View>                

                <Text style={estilos.tituloSecao}>OBSERVAÇÕES</Text>
                <View style={estilos.cardCampo}>
                    <TextInput
                        style={[estilos.valorCampo, { minHeight: 60, textAlignVertical: 'top' }]}
                        value={observacoes}
                        onChangeText={setObservacoes}
                        multiline
                        placeholder="Digite observações relevantes..."
                        placeholderTextColor="#6B7280"
                    />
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
                            <Ionicons style={estilos.icon} name="search" size={20} color="#70787B" />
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

            <VisualizadorLaudo
                visible={visualizando !== null}
                arquivos={visualizando ?? []}
                onFechar={() => setVisualizando(null)}
            />
        </View>
    );
}