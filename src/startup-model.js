export async function tryCallModel(first,retry){
 try{return await first()}catch{return retry()}
}
