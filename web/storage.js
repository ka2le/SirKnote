const opening = new Promise((resolve, reject) => {
  const request = indexedDB.open("sir-knote", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("data");
  request.onerror = () => reject(request.error);
  request.onsuccess = () => resolve(request.result);
});
export async function read() {
  const db = await opening;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("data", "readonly");
    const request = tx.objectStore("data").get("notebook");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function write(value) {
  const db = await opening;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("data", "readwrite");
    tx.objectStore("data").put(value, "notebook");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Saving was interrupted"));
  });
}
