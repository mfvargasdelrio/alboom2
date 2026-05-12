export const albumDateStart = (value) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};

export const albumDateEnd = (value) => {
  const date = new Date(value);
  date.setHours(23, 59, 59, 999);
  return date;
};

export const passesDateFilter = (asset, album, useTime = true) => {
  if (!useTime) return true;
  if (!album?.dateFilter || !album.startDate || !album.endDate) return true;
  const takenAt = new Date(asset.creationTime);
  return takenAt >= albumDateStart(album.startDate) && takenAt <= albumDateEnd(album.endDate);
};
