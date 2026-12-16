class CallPCM extends AudioWorkletProcessor {
  constructor({processorOptions:{size}}){
    super();
    this.frame=new Float32Array(size);
    this.at=0;
  }
  process(inputs){
    const channel=inputs[0]?.[0];
    if(!channel)return true;
    for(const sample of channel){
      this.frame[this.at++]=sample;
      if(this.at===this.frame.length){
        this.port.postMessage(this.frame.buffer,[this.frame.buffer]);
        this.frame=new Float32Array(this.at);this.at=0;
      }
    }
    return true;
  }
}
registerProcessor('call-pcm',CallPCM);
