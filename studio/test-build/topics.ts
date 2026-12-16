// The seven choices on the old form, before the back end supplied them.
export const originalTopics = Object.entries({
  taiwan: "台灣", plants: "植物", animals: "動物", food: "食物", nature: "自然風景", culture: "人文", other: "其他",
}).map(([code, name], index) => ({ code, name, description: "", position: index + 1 }));
