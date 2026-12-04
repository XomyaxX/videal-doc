// Холст, мудборд, волна 5, п.61: стиль новых фигур и стрелок как в FigJam — ровные линии (roughness 0, «architect»).
// Excalidraw по умолчанию рисует «от руки» (roughness 1). Меняется только стиль НОВЫХ объектов (currentItem*);
// уже нарисованные элементы и чужие документы не переписываются. Пользователь может вернуть «от руки» в свойствах.

export const ROUGHNESS_ARCHITECT = 0;

export const MOODBOARD_DEFAULT_APPSTATE = {
  currentItemRoughness: ROUGHNESS_ARCHITECT,
} as const;
