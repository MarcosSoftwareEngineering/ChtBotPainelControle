import 'package:flutter/material.dart';
import 'screens/home_screen.dart';

void main() {
  runApp(const SkayApp());
}

class SkayApp extends StatelessWidget {
  const SkayApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Skay — Motor de Disparos',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark(),
      home: const HomeScreen(),
    );
  }
}