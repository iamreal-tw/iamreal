/** The public page of a face's code, whether it is listed now or was listed before. */
export const facePagePath = (code: string): string => `/faces/${code}`;

/** The name to look for after opening the app from its home screen. */
export const findFaceInApp = (name: string): string => `在 app 選卡面時找「${name}」`;
