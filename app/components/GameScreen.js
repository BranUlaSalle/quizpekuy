"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import CuyDorado from "./CuyDorado";

const ACERTIJO_OPTIONS = [
  { tipo: "sol", nombre: "Sol", emoji: "☀️", className: "btn-choose-sol" },
  { tipo: "rio", nombre: "Río", emoji: "🌊", className: "btn-choose-rio" },
  { tipo: "montana", nombre: "Montaña", emoji: "⛰️", className: "btn-choose-montana" },
];

export default function GameScreen({ user, sala, onBackToMenu }) {
  // Phase management:
  // 1. "banner" (5 seconds: "Elija una opción solo cuando sea su turno")
  // 2. "countdown" (3 seconds: 3, 2, 1)
  // 3. "playing" (the game screen)
  const [phase, setPhase] = useState("banner");
  const [bannerSecondsLeft, setBannerSecondsLeft] = useState(5);
  const [countdownNum, setCountdownNum] = useState(3);

  // Room & game state from polling
  const [roomState, setRoomState] = useState(sala);
  const [players, setPlayers] = useState([]);

  // Active question modal for the player who chose the target card
  const [myQuestion, setMyQuestion] = useState(null);
  const [selectedQuestionCard, setSelectedQuestionCard] = useState(null);
  const [selectedAlt, setSelectedAlt] = useState(null);
  const [answering, setAnswering] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState("");
  const [answerCorrect, setAnswerCorrect] = useState(false);
  const [showQuestionCardPicker, setShowQuestionCardPicker] = useState(false);

  // Steal confirmation modal for the player attempting to steal
  const [showStealConfirm, setShowStealConfirm] = useState(false);
  const [showVictimPicker, setShowVictimPicker] = useState(false);
  const [selectedVictimId, setSelectedVictimId] = useState(null);
  const [selectedCardType, setSelectedCardType] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Global game over state
  const [winner, setWinner] = useState(null);
  const [endCountdown, setEndCountdown] = useState(30);

  // Error toast
  const [toastMsg, setToastMsg] = useState("");

  const endTimerRef = useRef(null);
  const serverOffsetRef = useRef(0);

  function showToast(msg) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(""), 3500);
  }

  // Initial 5-second banner timer
  useEffect(() => {
    if (roomState.inicioPartida || phase !== "banner") return;
    const interval = setInterval(() => {
      setBannerSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setPhase("countdown");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [phase, roomState.inicioPartida]);

  // 3-second countdown timer
  useEffect(() => {
    if (roomState.inicioPartida || phase !== "countdown") return;
    const interval = setInterval(() => {
      setCountdownNum((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setPhase("playing");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [phase, roomState.inicioPartida]);

  useEffect(() => {
    if (!roomState.inicioPartida) return;

    function syncPhase() {
      const remaining = roomState.inicioPartida - (Date.now() + serverOffsetRef.current);
      if (remaining > 3000) {
        setPhase("banner");
        setBannerSecondsLeft(Math.ceil((remaining - 3000) / 1000));
      } else if (remaining > 0) {
        setPhase("countdown");
        setCountdownNum(Math.ceil(remaining / 1000));
      } else {
        setPhase("playing");
        setCountdownNum(0);
      }
    }

    syncPhase();
    const interval = setInterval(syncPhase, 100);
    return () => clearInterval(interval);
  }, [roomState.inicioPartida]);

  // Polling game room state every 1.5 seconds
  const fetchGameState = useCallback(async () => {
    try {
      const res = await fetch(`/api/rooms/lobby?salaId=${sala.id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      if (typeof data.serverNow === "number") {
        serverOffsetRef.current = data.serverNow - Date.now();
      }
      setPlayers(data.jugadores || []);
      if (data.sala) {
        setRoomState(data.sala);
        if (data.sala.ganador) {
          setWinner(data.sala.ganador);
        } else {
          setWinner(null);
        }
      }
    } catch (e) {
      console.error("Error polling game:", e);
    }
  }, [sala.id]);

  useEffect(() => {
    fetchGameState();
    const interval = setInterval(fetchGameState, 1500);
    return () => clearInterval(interval);
  }, [fetchGameState]);

  // 30-second return to menu countdown when game ends
  useEffect(() => {
    if (winner) {
      setEndCountdown(30);
      endTimerRef.current = setInterval(() => {
        setEndCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(endTimerRef.current);
            onBackToMenu();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      if (endTimerRef.current) clearInterval(endTimerRef.current);
    }
    return () => {
      if (endTimerRef.current) clearInterval(endTimerRef.current);
    };
  }, [winner, onBackToMenu]);

  // Is it current user's turn?
  const isMyTurn = String(roomState.turnoActual) === String(user.id);
  const isCreator = String(roomState.creadorId) === String(user.id);
  const selectedQuestionCardMeta = ACERTIJO_OPTIONS.find(
    (option) => option.tipo === selectedQuestionCard
  );
  const turnActionLocked = !!roomState.preguntaActiva || !!roomState.alertaRobo?.activo;
  const ownQuestionInProgress =
    roomState.preguntaActiva &&
    String(roomState.preguntaActiva.jugadorId) === String(user.id);

  // Active question from someone else
  const otherPlayerAnswering =
    roomState.preguntaActiva && String(roomState.preguntaActiva.jugadorId) !== String(user.id)
      ? roomState.preguntaActiva
      : null;

  // Global steal alert from someone else
  const stealAlertActive =
    roomState.alertaRobo && roomState.alertaRobo.activo && String(roomState.alertaRobo.ladronId) !== String(user.id)
      ? roomState.alertaRobo
      : null;

  // --------------------------------------------------------------------------
  // ACTION 1: PREGUNTA
  // --------------------------------------------------------------------------
  function handlePressPregunta() {
    if (!isMyTurn) {
      showToast("⏳ Espera tu turno. Solo puedes pedir pregunta cuando sea tu turno.");
      return;
    }
    if (winner || turnActionLocked || actionLoading || myQuestion) return;

    setShowQuestionCardPicker(true);
  }

  async function handleSelectQuestionCard(tipoAcertijo) {
    if (
      !ACERTIJO_OPTIONS.some((option) => option.tipo === tipoAcertijo) ||
      !isMyTurn ||
      winner ||
      turnActionLocked ||
      actionLoading ||
      myQuestion
    ) {
      return;
    }

    setActionLoading(true);
    try {
      const res = await fetch("/api/rooms/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salaId: sala.id,
          userId: user.id,
          action: "PEDIR_PREGUNTA",
          data: { tipoAcertijo },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setMyQuestion(data.pregunta);
      setSelectedQuestionCard(data.pregunta.tipoAcertijo || tipoAcertijo);
      setSelectedAlt(null);
      setFeedbackMsg("");
      setAnswerCorrect(false);
      setShowQuestionCardPicker(false);
      fetchGameState();
    } catch (e) {
      showToast(e.message);
    } finally {
      setActionLoading(false);
    }
  }

  async function handleAnswerSubmit(index) {
    if (!myQuestion || !selectedQuestionCard || !isMyTurn || answering) return;
    setAnswering(true);
    setSelectedAlt(index);

    const letterMap = ["A", "B", "C", "D"];
    const chosenLetter = letterMap[index];

    try {
      const res = await fetch("/api/rooms/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salaId: sala.id,
          userId: user.id,
          action: "RESPONDER_PREGUNTA",
          data: { alternativaSeleccionada: chosenLetter },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      if (data.correcto) {
        const cardName = ACERTIJO_OPTIONS.find(
          (option) => option.tipo === data.tipoAcertijo
        )?.nombre;
        setAnswerCorrect(true);
        setFeedbackMsg(
          data.gano
            ? "¡CORRECTO! 🏆 Completaste las tres fichas y ganaste."
            : `¡CORRECTO! 🌟 Ganaste la ficha ${cardName || "elegida"}.`
        );
        if (data.gano) setWinner(data.ganador);
        setTimeout(() => {
          setMyQuestion(null);
          setSelectedQuestionCard(null);
          setSelectedAlt(null);
          setFeedbackMsg("");
          setAnswerCorrect(false);
          setAnswering(false);
          fetchGameState();
        }, 2200);
      } else {
        setAnswerCorrect(false);
        setFeedbackMsg("❌ RESPUESTA INCORRECTA. Tu turno ha terminado.");
        setTimeout(() => {
          setMyQuestion(null);
          setSelectedQuestionCard(null);
          setSelectedAlt(null);
          setFeedbackMsg("");
          setAnswering(false);
          fetchGameState();
        }, 2200);
      }
    } catch (e) {
      showToast(e.message);
      setAnswering(false);
    }
  }

  // --------------------------------------------------------------------------
  // ACTION 2: ROBAR
  // --------------------------------------------------------------------------
  async function handlePressRobar() {
    if (!isMyTurn) {
      showToast("⏳ Espera tu turno. Solo puedes robar cuando sea tu turno.");
      return;
    }
    if (winner) return;

    // Check if any other player has at least 1 card to steal
    const otherPlayersWithCards = players.filter(
      (p) => p.id !== user.id && p.cartas && (p.cartas.sol > 0 || p.cartas.rio > 0 || p.cartas.montana > 0)
    );

    if (otherPlayersWithCards.length === 0) {
      showToast("Ningún otro explorador tiene cartas de acertijo para robar todavía.");
      return;
    }

    // Trigger alert to other players and open confirmation for thief
    try {
      const res = await fetch("/api/rooms/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salaId: sala.id,
          userId: user.id,
          action: "ALERTA_ROBAR",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo iniciar el robo");
      setShowStealConfirm(true);
      fetchGameState();
    } catch (e) {
      showToast(e.message);
    }
  }

  async function handlePassTurn() {
    if (!isMyTurn || turnActionLocked || winner) return;
    setActionLoading(true);
    try {
      const res = await fetch("/api/rooms/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ salaId: sala.id, userId: user.id, action: "PASAR_TURNO" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast("Turno pasado al siguiente jugador.");
      fetchGameState();
    } catch (e) {
      showToast(e.message);
    } finally {
      setActionLoading(false);
    }
  }

  async function handleCancelSteal() {
    setShowStealConfirm(false);
    setShowVictimPicker(false);
    try {
      await fetch("/api/rooms/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salaId: sala.id,
          userId: user.id,
          action: "CANCELAR_ROBO",
        }),
      });
      fetchGameState();
    } catch (e) {
      console.error(e);
    }
  }

  function handleConfirmSteal() {
    setShowStealConfirm(false);
    setShowVictimPicker(true);
  }

  async function handleExecuteSteal(victimaId, tipoCarta) {
    setActionLoading(true);
    try {
      const res = await fetch("/api/rooms/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salaId: sala.id,
          userId: user.id,
          action: "EJECUTAR_ROBO",
          data: {
            victimaId,
            tipoAcertijo: tipoCarta,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setShowVictimPicker(false);
      setSelectedVictimId(null);
      setSelectedCardType(null);

      if (data.gano) {
        setWinner(data.ganador);
        showToast("👑 ¡HAS GANADO AL ROBAR LA ÚLTIMA CARTA! Completaste Sol, Río y Montaña.");
      } else {
        showToast(`🦹 ¡Le has robado con éxito la carta ${data.cartaRobada?.toUpperCase()}!`);
      }
      fetchGameState();
    } catch (e) {
      showToast(e.message);
    } finally {
      setActionLoading(false);
    }
  }

  // --------------------------------------------------------------------------
  // ACTION 3: REVANCHA
  // --------------------------------------------------------------------------
  async function handleRevancha() {
    setActionLoading(true);
    try {
      const res = await fetch("/api/rooms/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salaId: sala.id,
          userId: user.id,
          action: "REVANCHA",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setWinner(null);
      setMyQuestion(null);
      setSelectedQuestionCard(null);
      setSelectedAlt(null);
      setFeedbackMsg("");
      setAnswerCorrect(false);
      setShowQuestionCardPicker(false);
      setShowStealConfirm(false);
      setShowVictimPicker(false);
      setPhase("banner");
      setBannerSecondsLeft(5);
      setCountdownNum(3);
      showToast("🔥 ¡REVANCHA INICIADA! Nueva partida con las cartas limpias.");
      fetchGameState();
    } catch (e) {
      showToast(e.message);
    } finally {
      setActionLoading(false);
    }
  }

  // --------------------------------------------------------------------------
  const startingPlayerIndex = players.findIndex((player) => String(player.id) === String(roomState.turnoActual));
  const turnOrder = roomState.ordenTurnos?.length
    ? roomState.ordenTurnos.map((playerId) => players.find((player) => String(player.id) === String(playerId))).filter(Boolean)
    : startingPlayerIndex < 0
      ? players
      : [...players.slice(startingPlayerIndex), ...players.slice(0, startingPlayerIndex)];

  // RENDER: PHASE 1 (5s Banner)
  // --------------------------------------------------------------------------
  if (phase === "banner") {
    return (
      <div className="screen-wrapper fade-in">
        <div className="hud-card initial-banner-card">
          <div className="cuy-badge-container">
            <div className="cuy-badge">
              <CuyDorado size={58} />
            </div>
          </div>
          <h2 className="banner-alert-title">¡ATENCIÓN EXPLORADORES!</h2>
          <div className="banner-message-box">
            <p className="banner-main-text">
              "Cuando sea tu turno, toca tu recuadro para responder la pregunta"
            </p>
          </div>
          <p className="banner-timer-note">
            Iniciando la partida en {bannerSecondsLeft}s...
          </p>
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // RENDER: PHASE 2 (3s Countdown)
  // --------------------------------------------------------------------------
  if (phase === "countdown") {
    return (
      <div className="screen-wrapper fade-in">
        <div className="hud-card countdown-card">
          <div className="cuy-badge" style={{ margin: "0 auto 16px" }}>
            <CuyDorado size={48} />
          </div>
          <h3 className="countdown-label">LA PARTIDA COMIENZA EN</h3>
          <div className="countdown-big-number">{countdownNum}</div>
          <div style={{ marginTop: "14px", display: "flex", justifyContent: "center", gap: "10px", flexWrap: "wrap" }}>
            {turnOrder.map((player, index) => (
              <span key={player.id} className="lobby-room-badge">
                Turno {index + 1}: {String(player.id) === String(user.id) ? "Tú" : player.nombre}
              </span>
            ))}
          </div>
          <p className="countdown-sub">¡Prepárense para responder o robar!</p>
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // RENDER: PHASE 3 (Main Game Board)
  // --------------------------------------------------------------------------
  const currentTurnPlayer = players.find((p) => String(p.id) === String(roomState.turnoActual));
  const currentTurnName = currentTurnPlayer ? currentTurnPlayer.nombre.split(" ")[0] : "Explorador";
  const myCards =
    players.find((player) => String(player.id) === String(user.id))?.cartas ||
    { sol: 0, rio: 0, montana: 0 };

  return (
    <div className="screen-wrapper fade-in">
      <div className="hud-card game-board-card">
        {/* Top Header */}
        <div className="game-top-bar">
          <div className="game-brand">
            <CuyDorado size={38} />
            <div>
              <span className="game-room-code">SALA #{roomState.codigo}</span>
              <span className="game-category-tag">
                {roomState.categoria ? roomState.categoria.replace("_", " ").toUpperCase() : "QUIZPEKUY"}
              </span>
            </div>
          </div>

          {/* Current Turn Badge */}
          <div className={`turn-indicator-pill ${isMyTurn ? "turn-is-mine" : "turn-is-other"}`}>
            <span className="turn-pulse-dot"></span>
            <span>
              {isMyTurn ? "✨ ¡ES TU TURNO!" : `👉 Turno de: ${currentTurnName}`}
            </span>
          </div>
        </div>

        {/* Global Toast / Alert */}
        {toastMsg && (
          <div className="game-toast fade-in">
            <span>{toastMsg}</span>
          </div>
        )}

        {/* GLOBAL ALERT: Someone else is stealing! */}
        {stealAlertActive && (
          <div className="steal-global-alert fade-in">
            <span className="alert-siren">🚨</span>
            <div className="steal-alert-text">
              <strong>¡ALERTA EN LA SALA!</strong>
              <p>{stealAlertActive.mensaje}</p>
            </div>
          </div>
        )}

        {/* GLOBAL ALERT: Someone else is answering a question! */}
        {otherPlayerAnswering && (
          <div className="other-answering-banner fade-in">
            <div className="answering-tag">
              <span>📜</span>
              <span>{otherPlayerAnswering.jugadorNombre} está respondiendo:</span>
            </div>
            <p className="other-question-text">"{otherPlayerAnswering.texto}"</p>
            <span className="alternatives-hidden-tag">
              🔒 Alternativas ocultas para los demás exploradores
            </span>
          </div>
        )}

        {/* WINNER SCREEN / CELEBRATION */}
        {winner && (
          <div className="winner-overlay-card fade-in">
            <div className="cuy-badge-container">
              <div className="cuy-badge">
                <CuyDorado size={68} />
              </div>
            </div>
            <div className="winner-crown-icon">👑</div>
            <h1 className="winner-headline">¡TENEMOS UN GANADOR!</h1>
            <p className="winner-player-name">{winner.nombre}</p>
            <p className="winner-lore">
              Ha conseguido la sagrada tríada andina: <strong>Sol ☀️, Río 🌊 y Montaña ⛰️</strong>
            </p>

            <div className="winner-triad-display">
              <div className="triad-badge gold-glow">☀️ SOL</div>
              <div className="triad-badge blue-glow">🌊 RÍO</div>
              <div className="triad-badge green-glow">⛰️ MONTAÑA</div>
            </div>

            <p className="auto-redirect-note">
              Volviendo al menú en <strong>{endCountdown}</strong> segundos automáticamente...
            </p>

            <div className="winner-actions-row">
              {isCreator && (
                <button
                  type="button"
                  className="btn-revancha"
                  onClick={handleRevancha}
                  disabled={actionLoading}
                >
                  🔄 ¡Revancha! (Volver a jugar)
                </button>
              )}
              <button
                type="button"
                className="secondary-back-btn"
                onClick={onBackToMenu}
              >
                Volver al menú principal
              </button>
            </div>
          </div>
        )}

        {/* ALL PLAYERS DISPLAY (Circles with name on top, cards below) */}
        <div className="players-horizontal-roster">
          {players.map((p) => {
            const isTurn = String(roomState.turnoActual) === String(p.id);
            const isMe = String(p.id) === String(user.id);
            const rawName = (isMe && user.name) ? user.name : (p.nombre || "Explorador");
            const firstName = rawName.split(" ")[0];
            const displayPhoto = (isMe && user.picture) ? user.picture : p.foto;
            const cartas = p.cartas || { sol: 0, rio: 0, montana: 0 };
            const canOpenQuestion =
              isMe &&
              isTurn &&
              !turnActionLocked &&
              !actionLoading &&
              !myQuestion &&
              !showQuestionCardPicker &&
              !winner;
            const questionInProgress =
              roomState.preguntaActiva &&
              String(roomState.preguntaActiva.jugadorId) === String(p.id);
            let cardActionLabel;
            if (isMe) {
              if (canOpenQuestion) {
                cardActionLabel = "Tu casilla: toca y elige una ficha";
              } else if (showQuestionCardPicker) {
                cardActionLabel = "Elige la ficha para tu pregunta";
              } else if (myQuestion || questionInProgress) {
                cardActionLabel = "Tu pregunta está en curso";
              } else if (turnActionLocked) {
                cardActionLabel = "Espera a que termine la acción";
              } else {
                cardActionLabel = "Espera tu turno";
              }
            } else if (questionInProgress) {
              cardActionLabel = "Respondiendo pregunta";
            } else {
              cardActionLabel = isTurn ? "Turno actual" : "Esperando turno";
            }

            return (
              <button
                key={p.id}
                type="button"
                className={`player-circle-item player-circle-trigger ${isTurn ? "item-active-turn" : ""} ${isMe ? "item-is-me" : ""} ${canOpenQuestion ? "item-can-open-question" : ""}`}
                onClick={isMe ? handlePressPregunta : undefined}
                disabled={!canOpenQuestion}
                aria-label={isMe ? cardActionLabel : `${rawName}: ${cardActionLabel}`}
              >
                <span className="player-roster-heading">
                  <span className="player-roster-name" title={rawName}>{firstName}</span>
                  <span className="player-roster-tags">
                    {isMe && <span className="player-you-tag">Tú</span>}
                    {isTurn && <span className="player-turn-tag" aria-label="Turno actual">⚡</span>}
                  </span>
                </span>

                {/* Profile Circle */}
                <div className="player-circle-avatar-wrapper">
                  {displayPhoto ? (
                    <img
                      className="player-circle-avatar"
                      src={displayPhoto}
                      alt={rawName}
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="player-circle-fallback">
                      <CuyDorado size={36} />
                    </div>
                  )}
                </div>

                {/* Acertijo Cards Acquired (Sol, Río, Montaña) */}
                <div className="player-cards-row">
                  <div
                    className={`card-acertijo-chip ${cartas.sol > 0 ? "chip-obtained-sol" : "chip-empty"}`}
                    title={`Sol: ${cartas.sol}`}
                  >
                    ☀️ {cartas.sol > 0 && <span className="card-qty">{cartas.sol}</span>}
                  </div>
                  <div
                    className={`card-acertijo-chip ${cartas.rio > 0 ? "chip-obtained-rio" : "chip-empty"}`}
                    title={`Río: ${cartas.rio}`}
                  >
                    🌊 {cartas.rio > 0 && <span className="card-qty">{cartas.rio}</span>}
                  </div>
                  <div
                    className={`card-acertijo-chip ${cartas.montana > 0 ? "chip-obtained-montana" : "chip-empty"}`}
                    title={`Montaña: ${cartas.montana}`}
                  >
                    ⛰️ {cartas.montana > 0 && <span className="card-qty">{cartas.montana}</span>}
                  </div>
                </div>

                {/* Victory Progress Indicator */}
                <span className="triad-progress-text">
                  {cartas.sol >= 1 && cartas.rio >= 1 && cartas.montana >= 1
                    ? "¡Tríada completa! 🏆"
                    : `${(cartas.sol > 0 ? 1 : 0) + (cartas.rio > 0 ? 1 : 0) + (cartas.montana > 0 ? 1 : 0)} / 3 tipos`}
                </span>
                <span className="player-turn-action">
                  {canOpenQuestion && <span aria-hidden="true">📜 </span>}
                  {cardActionLabel}
                </span>
              </button>
            );
          })}
        </div>

        {/* MAIN GAME ACTIONS (Pregunta y Robar) */}
        {!winner && (
          <div className="main-game-actions-panel">
            <div className="action-hint-banner">
              {isMyTurn ? (
                myQuestion || ownQuestionInProgress ? (
                  <span className="hint-highlight">📜 Tu pregunta está abierta. Solo tú puedes elegir una respuesta.</span>
                ) : turnActionLocked ? (
                  <span>Termina la acción actual antes de abrir otra.</span>
                ) : (
                  <span className="hint-highlight">
                    🎯 Toca tu recuadro, elige Sol, Río o Montaña y responde la pregunta.
                  </span>
                )
              ) : (
                <span>Solo quien tiene el turno puede tocar su recuadro y responder. Espera al tuyo.</span>
              )}
            </div>

            <div className="two-buttons-grid">
              <div
                className={`game-big-btn btn-pregunta question-tile-instruction ${isMyTurn && !turnActionLocked ? "btn-active-glow" : "btn-muted"}`}
                role="status"
                aria-live="polite"
              >
                <div className="btn-icon-circle">📜</div>
                <div className="btn-label-group">
                  <span className="btn-action-name">Casilla de acertijo</span>
                  <span className="btn-action-sub">
                    {isMyTurn
                      ? myQuestion || ownQuestionInProgress
                        ? "Tu pregunta está abierta en pantalla"
                        : "Elige Sol, Río o Montaña antes de responder"
                      : "Se activa al llegar tu turno"}
                  </span>
                </div>
              </div>

              {/* BUTTON 2: ROBAR */}
              <button
                type="button"
                className={`game-big-btn btn-robar ${isMyTurn && !turnActionLocked ? "btn-active-glow" : "btn-muted"}`}
                onClick={handlePressRobar}
                disabled={!isMyTurn || turnActionLocked || actionLoading || !!myQuestion || !!winner}
              >
                <div className="btn-icon-circle">🦹</div>
                <div className="btn-label-group">
                  <span className="btn-action-name">Robar</span>
                  <span className="btn-action-sub">Róbale una carta a un rival</span>
                </div>
              </button>
            </div>
            <button type="button" className="secondary-back-btn" onClick={handlePassTurn} disabled={!isMyTurn || turnActionLocked || actionLoading || !!winner} style={{ marginTop: "14px" }}>Pasar turno</button>
          </div>
        )}

        {/* Elegir la ficha antes de generar la pregunta */}
        {showQuestionCardPicker && !myQuestion && (
          <div className="modal-backdrop fade-in">
            <div className="question-modal-card question-card-picker-modal">
              <div className="modal-header">
                <span className="modal-badge-number">ELIGE TU FICHA</span>
                <span className="modal-rule-tag">Antes de ver la pregunta</span>
              </div>

              <h2 className="modal-question-text">¿Por cuál ficha quieres responder?</h2>
              <p className="question-card-picker-hint">
                Si aciertas, sumarás la ficha que elijas a tu colección.
              </p>

              <div className="picker-buttons-row">
                {ACERTIJO_OPTIONS.map((option) => (
                  <button
                    key={option.tipo}
                    type="button"
                    className={`btn-card-choose ${option.className}`}
                    onClick={() => handleSelectQuestionCard(option.tipo)}
                    disabled={actionLoading}
                  >
                    <span className="choose-icon">{option.emoji}</span>
                    <span className="choose-name">{option.nombre}</span>
                    <span className="choose-count">
                      Tienes {myCards[option.tipo] || 0}
                    </span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="secondary-back-btn question-card-picker-cancel"
                onClick={() => setShowQuestionCardPicker(false)}
                disabled={actionLoading}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* MODAL 1: PREGUNTA ACTIVA CON 4 ALTERNATIVAS (Solo para quien la pidió) */}
        {myQuestion && (
          <div className="modal-backdrop fade-in">
            <div className="question-modal-card">
              <div className="modal-header">
                <span className="modal-badge-number">PREGUNTA #{myQuestion.numero}</span>
                <span className="modal-rule-tag">
                  {selectedQuestionCardMeta?.emoji} Ficha {selectedQuestionCardMeta?.nombre}
                </span>
              </div>

              <h2 className="modal-question-text">{myQuestion.texto}</h2>

              {/* 4 Alternatives */}
              <div className="alternatives-grid">
                {myQuestion.alternativas.map((alt, idx) => {
                  const letter = ["A", "B", "C", "D"][idx];
                  const isSelected = selectedAlt === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      className={`alt-option-btn ${isSelected ? "alt-selected" : ""}`}
                      onClick={() => handleAnswerSubmit(idx)}
                      disabled={answering || !isMyTurn}
                    >
                      <span className="alt-letter">{letter}</span>
                      <span className="alt-text">{alt}</span>
                    </button>
                  );
                })}
              </div>

              {/* Feedback text */}
              {feedbackMsg && (
                <div className={`answer-feedback ${answerCorrect ? "feedback-success" : "feedback-error"}`}>
                  <span>{feedbackMsg}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* MODAL 2: CONFIRMACIÓN DE ROBO (Paso o Estoy seguro) */}
        {showStealConfirm && (
          <div className="modal-backdrop fade-in">
            <div className="steal-confirm-dialog">
              <div className="steal-dialog-icon">🦹</div>
              <h2 className="steal-dialog-title">¿Seguro que quiere robar?</h2>
              <p className="steal-dialog-desc">
                Se notificará a todos en la sala que vas a realizar un robo de carta acertijo.
              </p>

              <div className="steal-dialog-buttons">
                <button
                  type="button"
                  className="btn-step-pass"
                  onClick={handleCancelSteal}
                >
                  Paso (Cancelar)
                </button>
                <button
                  type="button"
                  className="btn-step-sure"
                  onClick={handleConfirmSteal}
                >
                  Estoy seguro
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL 3: ELEGIR A QUÉ JUGADOR Y QUÉ CARTA ROBAR */}
        {showVictimPicker && (
          <div className="modal-backdrop fade-in">
            <div className="victim-picker-dialog">
              <h2 className="victim-picker-title">Elige a qué jugador robar</h2>
              <p className="victim-picker-subtitle">
                Puedes robar una carta de cualquier usuario que tenga al menos un acertijo:
              </p>

              <div className="victim-list">
                {players
                  .filter((p) => p.id !== user.id)
                  .map((p) => {
                    const cartas = p.cartas || { sol: 0, rio: 0, montana: 0 };
                    const hasCards = cartas.sol > 0 || cartas.rio > 0 || cartas.montana > 0;

                    return (
                      <div
                        key={p.id}
                        className={`victim-item-card ${!hasCards ? "victim-no-cards" : ""}`}
                      >
                        <div className="victim-item-info">
                          <span className="victim-name">{p.nombre}</span>
                          <span className="victim-cards-count">
                            {hasCards
                              ? `Tiene: ${cartas.sol > 0 ? `☀️ Sol(${cartas.sol}) ` : ""}${cartas.rio > 0 ? `🌊 Río(${cartas.rio}) ` : ""}${cartas.montana > 0 ? `⛰️ Montaña(${cartas.montana})` : ""}`
                              : "No tiene cartas"}
                          </span>
                        </div>

                        {hasCards ? (
                          <div className="victim-card-options">
                            {cartas.sol > 0 && (
                              <button
                                type="button"
                                className="steal-card-btn"
                                onClick={() => handleExecuteSteal(p.id, "sol")}
                                disabled={actionLoading}
                              >
                                Robar ☀️ Sol
                              </button>
                            )}
                            {cartas.rio > 0 && (
                              <button
                                type="button"
                                className="steal-card-btn"
                                onClick={() => handleExecuteSteal(p.id, "rio")}
                                disabled={actionLoading}
                              >
                                Robar 🌊 Río
                              </button>
                            )}
                            {cartas.montana > 0 && (
                              <button
                                type="button"
                                className="steal-card-btn"
                                onClick={() => handleExecuteSteal(p.id, "montana")}
                                disabled={actionLoading}
                              >
                                Robar ⛰️ Montaña
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="no-cards-tag">Sin cartas</span>
                        )}
                      </div>
                    );
                  })}
              </div>

              <div style={{ marginTop: "16px", textAlign: "center" }}>
                <button
                  type="button"
                  className="secondary-back-btn"
                  onClick={handleCancelSteal}
                >
                  Cancelar robo
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Footer Back Button */}
        <div className="game-footer-bar">
          <button
            type="button"
            className="secondary-back-btn"
            onClick={onBackToMenu}
          >
            ← Salir al menú principal
          </button>
        </div>
      </div>
    </div>
  );
}
