export const DEFAULT_REMINDER_MINUTE=20*60;

export function timeFromMinute(minute){
  const valid=Number.isInteger(minute)&&minute>=0&&minute<1440?minute:DEFAULT_REMINDER_MINUTE;
  return [Math.floor(valid/60),valid%60].map(n=>String(n).padStart(2,'0')).join(':');
}

export function minuteFromTime(value){
  if(typeof value!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))return null;
  const [hours,minutes]=value.split(':').map(Number);
  return hours*60+minutes;
}
