const winston = require('winston');
const config = require('./config');

const enumerateErrorFormat = winston.format((info) => {
  if (info instanceof Error) {
    Object.assign(info, { message: info.stack });
  }
  return info;
});

const logger = winston.createLogger({
  level: config.env === 'development' ? 'debug' : 'info',
  format: winston.format.combine(
    enumerateErrorFormat(),
    config.env === 'development' ? winston.format.colorize() : winston.format.uncolorize(),
    winston.format.splat(),
    winston.format.printf(({ level, message }) => {
      let text=String(message);
      for(const key of [process.env.OPENAI_API_KEY,process.env.EODHD_API_TOKEN]) if(key&&key.length>4) text=text.split(key).join('[credential]');
      text=text.replace(/sk-[A-Za-z0-9_-]{8,}/g,'[credential]').replace(/api_token=[^&\s]+/gi,'api_token=[credential]');
      return `${level}: ${text}`;
    })
  ),
  transports: [
    new winston.transports.Console({
      stderrLevels: ['error'],
    }),
  ],
});

module.exports = logger;
