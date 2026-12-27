export function getGalleryTokenSecret() {
    return process.env.JWT_SECRET || process.env.MONGOURI || process.env.MONGOURIOFFLINE || null;
}
