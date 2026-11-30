import { NextResponse } from "next/server";
import { query, isUsingMemory, memoryStore, obtenerPreguntasPorCategoria } from "../../../lib/db";

const ACERTIJO_TYPES = ["sol", "rio", "montana"];

// Checks victory condition: player must have 1 sol, 1 rio and 1 montana
function tieneTriadaGanadora(cartas) {
  if (!cartas) return false;
  return (cartas.sol >= 1) && (cartas.rio >= 1) && (cartas.montana >= 1);
}

// Next turn helper
function getNextPlayerId(players, currentUserId) {
  if (!players || players.length === 0) return null;
  const currentIndex = players.findIndex(p => String(p.usuario_id) === String(currentUserId));
  if (currentIndex === -1) return players[0].usuario_id;
  const nextIndex = (currentIndex + 1) % players.length;
  return players[nextIndex].usuario_id;
}

export async function POST(request) {
  try {
    const { salaId, userId, action, data = {} } = await request.json();

    if (!salaId || !userId || !action) {
      return NextResponse.json({ error: "Parámetros incompletos" }, { status: 400 });
    }

    const idNumber = parseInt(salaId, 10);

    if (isUsingMemory()) {
      const sala = memoryStore.salas.find(s => s.id === idNumber);
      if (!sala) {
        return NextResponse.json({ error: "Sala no encontrada" }, { status: 404 });
      }

      const players = memoryStore.salaJugadores
        .filter(sj => sj.sala_id === sala.id)
        .sort((a, b) => (a.orden_turno ?? 0) - (b.orden_turno ?? 0));
      const currentPlayerRecord = players.find(p => String(p.usuario_id) === String(userId));
      if (!currentPlayerRecord) {
        return NextResponse.json({ error: "Jugador no pertenece a esta sala" }, { status: 403 });
      }

      const userObj = memoryStore.usuarios.find(u => u.id_usuario === userId);
      const userName = userObj ? userObj.nombre : "Jugador";

      // ----------------------------------------------------------------------
      // 1. PEDIR PREGUNTA
      // ----------------------------------------------------------------------
      if (action === "PEDIR_PREGUNTA") {
        if (sala.estado !== "jugando") {
          return NextResponse.json({ error: "La partida no está en curso" }, { status: 409 });
        }

        if (String(sala.turno_actual) !== String(userId)) {
          return NextResponse.json({ error: "No es tu turno de responder" }, { status: 403 });
        }

        if (sala.pregunta_activa || sala.alerta_robo?.activo) {
          return NextResponse.json({ error: "Ya hay una opción en curso en la sala" }, { status: 409 });
        }

        const { tipoAcertijo } = data;
        if (!ACERTIJO_TYPES.includes(tipoAcertijo)) {
          return NextResponse.json({ error: "Elige Sol, Río o Montaña antes de pedir la pregunta" }, { status: 400 });
        }

        // Get questions for this room
        const roomQs = memoryStore.preguntas.filter(q => q.sala_id === sala.id);
        const idx = (sala.indice_pregunta || 0) % (roomQs.length || 1);
        const q = roomQs[idx] || {
          numero: idx + 1,
          texto: "¿Cuál es el volcán tutelar de Arequipa?",
          alternativa_a: "Chachani",
          alternativa_b: "Misti",
          alternativa_c: "Pichu Pichu",
          alternativa_d: "Ampato",
          respuesta_correcta: "B",
        };
        sala.indice_pregunta = idx + 1;

        sala.pregunta_activa = {
          jugadorId: userId,
          jugadorNombre: userName,
          numero: q.numero || idx + 1,
          texto: q.texto,
          alternativas: [q.alternativa_a, q.alternativa_b, q.alternativa_c, q.alternativa_d],
          correcta: q.respuesta_correcta || "B",
          tipoAcertijo,
        };

        // Return alternatives ONLY to the player who asked
        return NextResponse.json({
          ok: true,
          pregunta: {
            numero: sala.pregunta_activa.numero,
            texto: sala.pregunta_activa.texto,
            alternativas: sala.pregunta_activa.alternativas,
            tipoAcertijo: sala.pregunta_activa.tipoAcertijo,
          },
        });
      }

      // ----------------------------------------------------------------------
      // 2. RESPONDER PREGUNTA
      // ----------------------------------------------------------------------
      if (action === "RESPONDER_PREGUNTA") {
        if (!sala.pregunta_activa ||
            String(sala.pregunta_activa.jugadorId) !== String(userId) ||
            String(sala.turno_actual) !== String(userId)) {
          return NextResponse.json({ error: "No hay una pregunta activa para ti" }, { status: 400 });
        }

        const tipoAcertijo = sala.pregunta_activa.tipoAcertijo;
        if (!ACERTIJO_TYPES.includes(tipoAcertijo)) {
          return NextResponse.json({ error: "La pregunta no tiene una ficha asignada" }, { status: 409 });
        }

        const { alternativaSeleccionada } = data; // e.g., 'A', 'B', 'C', 'D' o index 0..3
        let isCorrect = false;

        const correctLetter = sala.pregunta_activa.correcta.toUpperCase();
        if (typeof alternativaSeleccionada === "string") {
          const selUpper = alternativaSeleccionada.toUpperCase();
          if (selUpper === correctLetter) isCorrect = true;
          // check if they passed the full alternative text matching the correct one
          const mapLetters = ["A", "B", "C", "D"];
          const correctIdx = mapLetters.indexOf(correctLetter);
          if (correctIdx >= 0 && sala.pregunta_activa.alternativas[correctIdx] === alternativaSeleccionada) {
            isCorrect = true;
          }
        } else if (typeof alternativaSeleccionada === "number") {
          const mapLetters = ["A", "B", "C", "D"];
          if (mapLetters[alternativaSeleccionada] === correctLetter) isCorrect = true;
        }

        if (isCorrect) {
          if (!currentPlayerRecord.cartas) {
            currentPlayerRecord.cartas = { sol: 0, rio: 0, montana: 0 };
          }
          currentPlayerRecord.cartas[tipoAcertijo] =
            (currentPlayerRecord.cartas[tipoAcertijo] || 0) + 1;

          const gano = tieneTriadaGanadora(currentPlayerRecord.cartas);
          if (gano) {
            sala.ganador = { id: userId, nombre: userName };
            sala.estado = "terminada";
            sala.tiempo_fin = Date.now() + 30000;
          }

          sala.pregunta_activa = null;
          if (!gano) {
            sala.turno_actual = getNextPlayerId(players, userId);
          }

          return NextResponse.json({
            ok: true,
            correcto: true,
            tipoAcertijo,
            cartas: currentPlayerRecord.cartas,
            gano,
            ganador: sala.ganador,
            siguienteTurno: sala.turno_actual,
          });
        } else {
          // Incorrect: advance turn to next player
          sala.pregunta_activa = null;
          sala.turno_actual = getNextPlayerId(players, userId);

          return NextResponse.json({
            ok: true,
            correcto: false,
            mensaje: "Respuesta incorrecta. Pasa el turno al siguiente explorador.",
            siguienteTurno: sala.turno_actual,
          });
        }
      }

      // ----------------------------------------------------------------------
      // 3. ALERTA ROBAR
      // ----------------------------------------------------------------------
      if (action === "ALERTA_ROBAR") {
        if (sala.estado !== "jugando") {
          return NextResponse.json({ error: "La partida no está en curso" }, { status: 409 });
        }

        if (String(sala.turno_actual) !== String(userId)) {
          return NextResponse.json({ error: "No es tu turno de robar" }, { status: 403 });
        }

        if (sala.pregunta_activa || sala.alerta_robo?.activo) {
          return NextResponse.json({ error: "Ya hay una opción en curso en la sala" }, { status: 409 });
        }

        const hasStealableCards = players.some(
          (player) =>
            String(player.usuario_id) !== String(userId) &&
            ACERTIJO_TYPES.some((tipo) => (player.cartas?.[tipo] || 0) > 0)
        );
        if (!hasStealableCards) {
          return NextResponse.json(
            { error: "Ningún rival tiene cartas disponibles para robar" },
            { status: 409 }
          );
        }

        sala.alerta_robo = {
          activo: true,
          ladronId: userId,
          ladronNombre: userName,
          mensaje: `¡Alerta! ${userName} va a robar una carta acertijo...`,
        };

        return NextResponse.json({ ok: true, alertaRobo: sala.alerta_robo });
      }

      if (action === "CANCELAR_ROBO") {
        if (!sala.alerta_robo?.activo ||
            String(sala.alerta_robo.ladronId) !== String(userId) ||
            String(sala.turno_actual) !== String(userId)) {
          return NextResponse.json({ error: "No tienes un robo pendiente en tu turno" }, { status: 409 });
        }
        sala.alerta_robo = null;
        return NextResponse.json({ ok: true });
      }

      // ----------------------------------------------------------------------
      // 5. EJECUTAR ROBO ("Estoy seguro")
      // ----------------------------------------------------------------------
      if (action === "EJECUTAR_ROBO") {
        const { victimaId, tipoAcertijo } = data;
        if (!victimaId) {
          return NextResponse.json({ error: "Debes elegir a un jugador para robarle" }, { status: 400 });
        }
        if (String(victimaId) === String(userId)) {
          return NextResponse.json({ error: "No puedes robarte a ti mismo" }, { status: 400 });
        }
        if (!ACERTIJO_TYPES.includes(tipoAcertijo)) {
          return NextResponse.json({ error: "Elige una carta válida para robar" }, { status: 400 });
        }

        if (sala.estado !== "jugando" ||
            !sala.alerta_robo?.activo ||
            String(sala.alerta_robo.ladronId) !== String(userId) ||
            String(sala.turno_actual) !== String(userId)) {
          return NextResponse.json({ error: "No tienes un robo pendiente en tu turno" }, { status: 409 });
        }

        const victimaRecord = players.find(p => String(p.usuario_id) === String(victimaId));
        if (!victimaRecord) {
          return NextResponse.json({ error: "Jugador no encontrado" }, { status: 404 });
        }

        if (!victimaRecord.cartas) victimaRecord.cartas = { sol: 0, rio: 0, montana: 0 };
        if (!currentPlayerRecord.cartas) currentPlayerRecord.cartas = { sol: 0, rio: 0, montana: 0 };

        if ((victimaRecord.cartas[tipoAcertijo] || 0) <= 0) {
          return NextResponse.json({ error: "Ese jugador ya no tiene esa carta disponible" }, { status: 409 });
        }

        // Transfer card
        victimaRecord.cartas[tipoAcertijo] = Math.max(0, victimaRecord.cartas[tipoAcertijo] - 1);
        currentPlayerRecord.cartas[tipoAcertijo] = (currentPlayerRecord.cartas[tipoAcertijo] || 0) + 1;

        const victimaNombre = victimaRecord.nombre || "un jugador";

        // Check victory
        const gano = tieneTriadaGanadora(currentPlayerRecord.cartas);

        if (gano) {
          sala.ganador = { id: userId, nombre: userName };
          sala.estado = 'terminada';
          sala.tiempo_fin = Date.now() + 30000;
        }

        sala.alerta_robo = {
          activo: false,
          ladronId: userId,
          ladronNombre: userName,
          mensaje: `${userName} le robó una carta de ${tipoAcertijo.toUpperCase()} a ${victimaNombre}!`,
        };

        // Advance turn
        if (!gano) {
          sala.turno_actual = getNextPlayerId(players, userId);
        }

        return NextResponse.json({
          ok: true,
          gano,
          cartaRobada: tipoAcertijo,
          cartas: currentPlayerRecord.cartas,
          siguienteTurno: sala.turno_actual,
          ganador: sala.ganador,
        });
      }

      // ----------------------------------------------------------------------
      // 6. REVANCHA (Solo creador)
      // ----------------------------------------------------------------------
      if (action === "REVANCHA") {
        if (sala.creador_id !== userId) {
          return NextResponse.json({ error: "Solo el creador de la sala puede iniciar la revancha" }, { status: 403 });
        }

        // Reset game state
        sala.estado = 'jugando';
        sala.ganador = null;
        sala.alerta_robo = null;
        sala.pregunta_activa = null;
        sala.tiempo_fin = null;
        sala.turno_actual = players[0].usuario_id;
        sala.inicio_partida = Date.now() + 8000;
        sala.indice_pregunta = 0;

        // Reset all cards
        players.forEach(p => {
          p.cartas = { sol: 0, rio: 0, montana: 0 };
        });

        // Reshuffle questions
        const newQs = obtenerPreguntasPorCategoria(sala.categoria || "cultura_peruana", sala.cantidad_preguntas || 25);
        memoryStore.preguntas = memoryStore.preguntas.filter(q => q.sala_id !== sala.id);
        newQs.forEach((q, idx) => {
          memoryStore.preguntas.push({
            sala_id: sala.id,
            numero: idx + 1,
            texto: q.texto,
            alternativa_a: q.alternativas[0],
            alternativa_b: q.alternativas[1],
            alternativa_c: q.alternativas[2],
            alternativa_d: q.alternativas[3],
            respuesta_correcta: q.correcta,
            asignada_a: null,
          });
        });

        return NextResponse.json({ ok: true, mensaje: "Revancha iniciada" });
      }

      return NextResponse.json({ error: "Acción no reconocida" }, { status: 400 });
    }

    // Default response if not memory
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Error en acción de sala:", err);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
