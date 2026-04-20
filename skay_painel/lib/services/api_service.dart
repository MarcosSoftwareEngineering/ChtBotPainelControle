import 'dart:convert';
import 'package:http/http.dart' as http;

class ApiService {
  // O endereço do nosso Motor Node.js
  static const String baseUrl = 'http://127.0.0.1:3000';

  /// 1. Busca os dados do painel superior (Disparados, Agendados, Fila)
  static Future<Map<String, dynamic>> getMetrics() async {
    final response = await http.get(Uri.parse('$baseUrl/metrics'));
    if (response.statusCode == 200) {
      return jsonDecode(response.body);
    } else {
      throw Exception('Falha ao carregar métricas');
    }
  }

  /// 2. A NOVA VIA EXPRESSA: Envia os milhares de números e a mensagem de uma vez só
  static Future<Map<String, dynamic>> disparoEmMassa(String numerosBrutos, String mensagemPadrao) async {
    final response = await http.post(
      Uri.parse('$baseUrl/disparo-massa'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'numerosBrutos': numerosBrutos,
        'mensagemPadrao': mensagemPadrao,
      }),
    );

    if (response.statusCode == 200) {
      return jsonDecode(response.body);
    } else {
      final erro = jsonDecode(response.body);
      throw Exception(erro['message'] ?? 'Falha ao iniciar disparos em massa');
    }
  }

  /// 3. Reseta a sessão do WhatsApp
  static Future<void> resetarConexao() async {
    final response = await http.post(Uri.parse('$baseUrl/resetar'));
    if (response.statusCode != 200) {
      throw Exception('Falha ao resetar conexão com o WhatsApp');
    }
  }
}