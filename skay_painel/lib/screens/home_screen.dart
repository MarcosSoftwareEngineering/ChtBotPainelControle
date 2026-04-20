import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import '../services/api_service.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final TextEditingController _numerosController   = TextEditingController();
  final TextEditingController _mensagemController  = TextEditingController();
  final TextEditingController _chatInputController = TextEditingController();
  final ScrollController _scrollController = ScrollController();

  late io.Socket socket;

  final List<Map<String, dynamic>> _inbox = [];
  final Map<String, List<Map<String, dynamic>>> _conversas = {};
  String _numeroAtivoChat = '';

  Map _metrics = {
    'disparados': 0,
    'agendados': 0,
    'respondidos': 0,
    'na_fila': 0,
  };

  bool _carregando = false;
  bool _enviando = false;
  String _status = '';
  String _whatsappStatus = 'disconnected';

  @override
  void initState() {
    super.initState();
    _carregarDados();
    _conectarWebSocket();
  }

  @override
  void dispose() {
    socket.disconnect();
    _scrollController.dispose();
    _chatInputController.dispose();
    super.dispose();
  }

  // ─── WEBSOCKET ────────────────────────────────────────────
  void _conectarWebSocket() {
    try {
      socket = io.io(
        'http://127.0.0.1:3000',
        io.OptionBuilder()
            .setTransports(['websocket'])
            .enableAutoConnect()
            .enableReconnection()
            .setReconnectionDelay(2000)
            .build(),
      );

      socket.onConnect((_) {
        debugPrint('✅ Socket conectado — solicitando inbox...');
        socket.emit('inbox.solicitar');
      });

      socket.onReconnect((_) {
        debugPrint('🔄 Socket reconectado — re-solicitando inbox...');
        socket.emit('inbox.solicitar');
      });

      socket.on('qr_code', (qrText) {
        if (!mounted) return;
        _mostrarQrCodeDialog(qrText.toString());
        setState(() => _whatsappStatus = 'waiting_qr');
      });

      socket.on('whatsapp_status', (status) {
        if (!mounted) return;
        setState(() => _whatsappStatus = status.toString());
        if (status == 'connected') {
          if (Navigator.of(context, rootNavigator: true).canPop()) {
            Navigator.of(context, rootNavigator: true).pop();
          }
          socket.emit('inbox.solicitar');
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('✅ Skay Conectado ao WhatsApp!'),
              backgroundColor: Colors.green,
            ),
          );
        }
      });

      socket.on('metrics_update', (_) => _carregarDados());

      socket.on('inbox.update', (data) {
        if (!mounted) return;
        final raw = data['contatos'];
        if (raw == null || raw is! List) return;
        final contatos = raw
            .map<Map<String, dynamic>>((c) => Map<String, dynamic>.from(c as Map))
            .toList();
        setState(() {
          _inbox..clear()..addAll(contatos);
        });
      });

      socket.on('chat.historico', (data) {
        if (!mounted) return;
        final numero = data['numero'] as String? ?? '';
        final raw    = data['mensagens'];
        if (numero.isEmpty || raw == null || raw is! List) return;

        final msgs = raw.map<Map<String, dynamic>>((m) {
          final map = Map<String, dynamic>.from(m as Map);
          final texto = map['texto'] as String? ?? '';
          return {
            'mensagem': texto,
            'tipo': (map['isFromMe'] == true) ? 'enviada' : 'recebida',
            'ehMidia': _ehMidia(texto),
            'tipoMidia': _tipoMidia(texto),
          };
        }).toList();

        setState(() => _conversas[numero] = msgs);
        WidgetsBinding.instance.addPostFrameCallback((_) => _rolarParaBaixo());
      });

      socket.on('chat.message', (data) {
        if (!mounted) return;
        final numero = data['numero']  as String? ?? '';
        final texto  = data['texto']   as String? ?? '';
        final fromMe = data['isFromMe'] as bool?  ?? false;

        if (numero.isEmpty) return;

        setState(() {
          _conversas.putIfAbsent(numero, () => []);
          _conversas[numero]!.add({
            'mensagem': texto,
            'tipo': fromMe ? 'enviada' : 'recebida',
            'ehMidia': _ehMidia(texto),
            'tipoMidia': _tipoMidia(texto),
          });

          if (_numeroAtivoChat.isEmpty) _numeroAtivoChat = numero;
        });

        if (numero == _numeroAtivoChat) {
          WidgetsBinding.instance.addPostFrameCallback((_) => _rolarParaBaixo());
        }
      });

      socket.on('chat.enviado_ok', (_) {
        if (!mounted) return;
        setState(() => _enviando = false);
      });

      socket.on('chat.erro_envio', (data) {
        if (!mounted) return;
        setState(() => _enviando = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('❌ Erro ao enviar: ${data['erro']}'),
            backgroundColor: Colors.red,
          ),
        );
      });

      socket.on('reset_concluido', (_) {
        if (!mounted) return;
        setState(() => _status = '✅ Reset concluído! Aguardando QR Code...');
      });

    } catch (e) {
      debugPrint("Erro no WebSocket: $e");
    }
  }

  // ─── HELPERS DE MÍDIA ─────────────────────────────────────
  bool _ehMidia(String texto) {
    return texto == '[Mídia/Áudio]' ||
           texto == '[Mídia/Áudio/Documento]' ||
           texto.startsWith('[') && texto.endsWith(']');
  }

  String _tipoMidia(String texto) {
    if (texto.contains('Áudio')) return 'audio';
    if (texto.contains('Imagem')) return 'imagem';
    if (texto.contains('Vídeo')) return 'video';
    if (texto.contains('Documento')) return 'documento';
    return 'outro';
  }

  void _rolarParaBaixo() {
    if (_scrollController.hasClients) {
      _scrollController.animateTo(
        _scrollController.position.maxScrollExtent,
        duration: const Duration(milliseconds: 200),
        curve: Curves.easeOut,
      );
    }
  }

  // ─── AÇÕES ───────────────────────────────────────────────
  Future<void> _carregarDados() async {
    try {
      final metrics = await ApiService.getMetrics();
      if (mounted) setState(() => _metrics = metrics);
    } catch (e) {
      if (mounted) setState(() => _status = '⚠️ Motor offline. Inicie o Node.js.');
    }
  }

  Future<void> _salvarEDisparar() async {
    final numerosBrutos  = _numerosController.text.trim();
    final mensagemPadrao = _mensagemController.text.trim();

    if (numerosBrutos.isEmpty) {
      setState(() => _status = '⚠️ Cole a lista de números antes de disparar.');
      return;
    }

    setState(() { _carregando = true; _status = '🚀 Processando números...'; });

    try {
      final result = await ApiService.disparoEmMassa(numerosBrutos, mensagemPadrao);
      setState(() {
        _status = '✅ ${result['message']}';
        _carregando = false;
        _numerosController.clear();
        _mensagemController.clear();
      });
    } catch (e) {
      setState(() { _carregando = false; _status = '❌ Erro: $e'; });
    }
  }

  Future<void> _resetarConexao() async {
    setState(() => _status = '🔄 Resetando conexão...');
    await ApiService.resetarConexao();
    setState(() => _status = '✅ Reset enviado! O QR Code vai aparecer em breve.');
  }

  void _abrirChat(String numero) {
    setState(() => _numeroAtivoChat = numero);
    socket.emit('chat.join', {'numero': numero});
  }

  void _enviarRespostaChat() {
    final texto = _chatInputController.text.trim();
    if (texto.isEmpty || _numeroAtivoChat.isEmpty || _enviando) return;

    setState(() => _enviando = true);

    // Mostra imediatamente na tela
    setState(() {
      _conversas.putIfAbsent(_numeroAtivoChat, () => []);
      _conversas[_numeroAtivoChat]!.add({
        'mensagem': texto,
        'tipo': 'enviada',
        'ehMidia': false,
        'tipoMidia': '',
      });
    });

    socket.emit('chat.enviar', {
      'telefone': _numeroAtivoChat,
      'mensagem': texto,
    });

    _chatInputController.clear();
    WidgetsBinding.instance.addPostFrameCallback((_) => _rolarParaBaixo());
  }

  void _mostrarQrCodeDialog(String qrText) {
    showDialog(
      context: context,
      barrierDismissible: false,
      builder: (context) => AlertDialog(
        backgroundColor: Colors.white,
        title: const Text('📱 Escaneie o QR Code',
            style: TextStyle(color: Colors.black)),
        content: SizedBox(
          width: 300,
          height: 300,
          child: QrImageView(data: qrText, version: QrVersions.auto, size: 300),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Fechar', style: TextStyle(color: Colors.red)),
          ),
        ],
      ),
    );
  }

  // ─── WIDGET DE MENSAGEM ───────────────────────────────────
  Widget _buildMensagem(Map<String, dynamic> msg) {
    final isEnviada = msg['tipo'] == 'enviada';
    final ehMidia   = msg['ehMidia'] as bool? ?? false;
    final tipoMidia = msg['tipoMidia'] as String? ?? '';
    final texto     = msg['mensagem'] as String? ?? '';

    Widget conteudo;

    if (ehMidia) {
      // Ícone por tipo de mídia
      IconData icone;
      String label;
      Color cor;

      switch (tipoMidia) {
        case 'audio':
          icone = Icons.mic;
          label = '🎵 Áudio';
          cor   = Colors.green;
          break;
        case 'imagem':
          icone = Icons.image;
          label = '🖼️ Imagem';
          cor   = Colors.blue;
          break;
        case 'video':
          icone = Icons.videocam;
          label = '🎬 Vídeo';
          cor   = Colors.orange;
          break;
        case 'documento':
          icone = Icons.insert_drive_file;
          label = '📄 Documento';
          cor   = Colors.grey;
          break;
        default:
          icone = Icons.attach_file;
          label = '📎 Mídia';
          cor   = Colors.grey;
      }

      conteudo = Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icone, color: cor, size: 20),
          const SizedBox(width: 8),
          Text(label,
              style: TextStyle(
                  color: cor, fontSize: 13, fontStyle: FontStyle.italic)),
        ],
      );
    } else {
      conteudo = Text(texto,
          style: const TextStyle(color: Colors.white, fontSize: 13));
    }

    return Align(
      alignment: isEnviada ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        constraints: const BoxConstraints(maxWidth: 260),
        decoration: BoxDecoration(
          color: isEnviada
              ? const Color(0xFF00B4D8)
              : const Color(0xFF2A2A3C),
          borderRadius: BorderRadius.only(
            topLeft:     const Radius.circular(12),
            topRight:    const Radius.circular(12),
            bottomLeft:  isEnviada ? const Radius.circular(12) : Radius.zero,
            bottomRight: isEnviada ? Radius.zero : const Radius.circular(12),
          ),
        ),
        child: conteudo,
      ),
    );
  }

  // ─── UI ──────────────────────────────────────────────────
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF13131A),
      appBar: AppBar(
        backgroundColor: const Color(0xFF1C1C26),
        title: Row(
          children: [
            const Text('🚀 Skay — Motor de Disparos',
                style: TextStyle(fontWeight: FontWeight.bold, color: Colors.white)),
            const SizedBox(width: 10),
            Icon(Icons.circle, size: 12,
                color: _whatsappStatus == 'connected' ? Colors.green : Colors.red),
          ],
        ),
        actions: [
          TextButton.icon(
            onPressed: _resetarConexao,
            icon: const Icon(Icons.refresh, color: Colors.orange),
            label: const Text('Resetar Conexão',
                style: TextStyle(color: Colors.orange)),
          ),
          const SizedBox(width: 16),
        ],
      ),
      body: Column(
        children: [
          // ── Métricas ──
          Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceAround,
              children: [
                _buildMetricCard('Disparados',  _metrics['disparados'].toString(),  Colors.blue),
                _buildMetricCard('Agendados',   _metrics['agendados'].toString(),   Colors.green),
                _buildMetricCard('Respondidos', _metrics['respondidos'].toString(), Colors.purple),
                _buildMetricCard('Na Fila',     _metrics['na_fila'].toString(),     Colors.orange),
              ],
            ),
          ),

          if (_status.isNotEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Text(_status,
                  style: const TextStyle(color: Colors.amber, fontSize: 14)),
            ),

          Expanded(
            child: Row(
              children: [
                // ════ MOTOR DE DISPARO ════
                Expanded(
                  flex: 3,
                  child: Container(
                    margin: const EdgeInsets.all(16),
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: const Color(0xFF1C1C26),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Column(
                      children: [
                        Expanded(
                          child: Row(
                            children: [
                              Expanded(child: _buildTextField(
                                controller: _numerosController,
                                label: 'Lista de Números',
                                hint: 'Cole aqui os números...\nEx:\n5571999991111\nJoão;Mensagem',
                              )),
                              const SizedBox(width: 16),
                              Expanded(child: _buildTextField(
                                controller: _mensagemController,
                                label: 'Mensagem Padrão (Spintax)',
                                hint: 'Digite sua mensagem...\n\nUse Spintax: {Olá|Oi} mestre!',
                              )),
                            ],
                          ),
                        ),
                        const SizedBox(height: 16),
                        SizedBox(
                          width: double.infinity,
                          height: 56,
                          child: ElevatedButton.icon(
                            onPressed: _carregando ? null : _salvarEDisparar,
                            icon: _carregando
                                ? const SizedBox(width: 20, height: 20,
                                    child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                                : const Icon(Icons.send, color: Colors.white),
                            label: Text(
                              _carregando ? 'Enviando para o Motor...' : '🚀 Salvar e Iniciar Disparos',
                              style: const TextStyle(
                                  fontSize: 18, color: Colors.white, fontWeight: FontWeight.bold),
                            ),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF00B4D8),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),

                // ════ INBOX + CHAT ════
                Expanded(
                  flex: 2,
                  child: Container(
                    margin: const EdgeInsets.only(top: 16, bottom: 16, right: 16),
                    decoration: BoxDecoration(
                      color: const Color(0xFF1C1C26),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Row(
                      children: [

                        // ── Lista de Contatos ──
                        Container(
                          width: 170,
                          decoration: const BoxDecoration(
                            border: Border(right: BorderSide(color: Color(0xFF2A2A3C), width: 1.5)),
                          ),
                          child: Column(
                            children: [
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.all(16),
                                decoration: const BoxDecoration(
                                  color: Color(0xFF13131A),
                                  borderRadius: BorderRadius.only(topLeft: Radius.circular(8)),
                                ),
                                child: const Text('Conversas',
                                    style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                              ),
                              Expanded(
                                child: _inbox.isEmpty
                                    ? const Center(child: Text('Vazio',
                                          style: TextStyle(color: Colors.white38)))
                                    : ListView.builder(
                                        itemCount: _inbox.length,
                                        itemBuilder: (context, index) {
                                          final contato  = _inbox[index];
                                          final numero   = contato['numero'] as String;
                                          final preview  = contato['ultimaMensagem'] as String? ?? '';
                                          final naoLidas = contato['naoLidas'] as int? ?? 0;
                                          final isSelected = numero == _numeroAtivoChat;

                                          return ListTile(
                                            tileColor: isSelected
                                                ? const Color(0xFF2A2A3C)
                                                : Colors.transparent,
                                            leading: Stack(children: [
                                              const Icon(Icons.person, color: Colors.grey, size: 20),
                                              if (naoLidas > 0)
                                                Positioned(
                                                  right: 0, top: 0,
                                                  child: Container(
                                                    padding: const EdgeInsets.all(2),
                                                    decoration: const BoxDecoration(
                                                        color: Colors.green, shape: BoxShape.circle),
                                                    child: Text('$naoLidas',
                                                        style: const TextStyle(
                                                            color: Colors.white, fontSize: 9,
                                                            fontWeight: FontWeight.bold)),
                                                  ),
                                                ),
                                            ]),
                                            title: Text(numero,
                                                style: const TextStyle(color: Colors.white, fontSize: 12),
                                                overflow: TextOverflow.ellipsis),
                                            subtitle: Text(preview,
                                                style: const TextStyle(color: Colors.white54, fontSize: 11),
                                                maxLines: 1, overflow: TextOverflow.ellipsis),
                                            onTap: () => _abrirChat(numero),
                                          );
                                        },
                                      ),
                              ),
                            ],
                          ),
                        ),

                        // ── Chat ativo ──
                        Expanded(
                          child: Column(
                            children: [
                              // Header
                              Container(
                                padding: const EdgeInsets.all(16),
                                decoration: const BoxDecoration(
                                  color: Color(0xFF13131A),
                                  borderRadius: BorderRadius.only(topRight: Radius.circular(8)),
                                ),
                                child: Row(children: [
                                  const Icon(Icons.mark_chat_unread,
                                      color: Colors.purpleAccent, size: 20),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      _numeroAtivoChat.isEmpty
                                          ? 'Selecione um contato'
                                          : 'Monitorando: $_numeroAtivoChat',
                                      style: const TextStyle(
                                          color: Colors.white, fontSize: 14,
                                          fontWeight: FontWeight.bold),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                ]),
                              ),

                              // Mensagens
                              Expanded(
                                child: _numeroAtivoChat.isEmpty ||
                                        (_conversas[_numeroAtivoChat]?.isEmpty ?? true)
                                    ? const Center(child: Text('Nenhuma conversa selecionada.',
                                          style: TextStyle(color: Colors.white38)))
                                    : ListView.builder(
                                        controller: _scrollController,
                                        padding: const EdgeInsets.all(12),
                                        itemCount: _conversas[_numeroAtivoChat]!.length,
                                        itemBuilder: (context, index) {
                                          return _buildMensagem(
                                              _conversas[_numeroAtivoChat]![index]);
                                        },
                                      ),
                              ),

                              // ✅ Campo de resposta ATIVADO
                              Container(
                                padding: const EdgeInsets.all(10),
                                decoration: const BoxDecoration(
                                  color: Color(0xFF13131A),
                                  borderRadius: BorderRadius.only(
                                      bottomRight: Radius.circular(8)),
                                ),
                                child: Row(children: [
                                  Expanded(
                                    child: TextField(
                                      controller: _chatInputController,
                                      style: const TextStyle(color: Colors.white),
                                      onSubmitted: (_) => _enviarRespostaChat(),
                                      decoration: InputDecoration(
                                        hintText: _numeroAtivoChat.isEmpty
                                            ? 'Selecione um contato...'
                                            : 'Responder...',
                                        hintStyle: const TextStyle(color: Colors.white38),
                                        filled: true,
                                        fillColor: const Color(0xFF1C1C26),
                                        contentPadding: const EdgeInsets.symmetric(
                                            horizontal: 16, vertical: 10),
                                        border: OutlineInputBorder(
                                            borderRadius: BorderRadius.circular(20),
                                            borderSide: BorderSide.none),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Container(
                                    decoration: BoxDecoration(
                                      color: _numeroAtivoChat.isEmpty
                                          ? Colors.grey
                                          : const Color(0xFF00B4D8),
                                      shape: BoxShape.circle,
                                    ),
                                    child: IconButton(
                                      icon: _enviando
                                          ? const SizedBox(width: 18, height: 18,
                                              child: CircularProgressIndicator(
                                                  strokeWidth: 2, color: Colors.white))
                                          : const Icon(Icons.send, color: Colors.white, size: 20),
                                      onPressed: _numeroAtivoChat.isEmpty
                                          ? null
                                          : _enviarRespostaChat,
                                    ),
                                  ),
                                ]),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  // ─── WIDGETS AUXILIARES ───────────────────────────────────
  Widget _buildMetricCard(String title, String value, Color color) {
    return Column(
      children: [
        Text(value, style: TextStyle(color: color, fontSize: 24, fontWeight: FontWeight.bold)),
        const SizedBox(height: 4),
        Text(title, style: const TextStyle(color: Colors.grey, fontSize: 12)),
      ],
    );
  }

  Widget _buildTextField({
    required TextEditingController controller,
    required String label,
    required String hint,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        Expanded(
          child: TextField(
            controller: controller,
            maxLines: null,
            expands: true,
            textAlignVertical: TextAlignVertical.top,
            style: const TextStyle(color: Colors.white),
            decoration: InputDecoration(
              hintText: hint,
              hintStyle: const TextStyle(color: Colors.grey),
              filled: true,
              fillColor: const Color(0xFF13131A),
              border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(8), borderSide: BorderSide.none),
            ),
          ),
        ),
      ],
    );
  }
}

