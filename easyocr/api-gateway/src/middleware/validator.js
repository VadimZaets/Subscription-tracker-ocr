import Joi from 'joi';

const ocrRequestSchema = Joi.object({
  image_url: Joi.string().uri({ scheme: ['http', 'https'] }).required(),
  language: Joi.string().optional(),
}).required();

const batchOcrRequestSchema = Joi.object({
  image_urls: Joi.array()
    .items(Joi.string().uri({ scheme: ['http', 'https'] }))
    .min(1)
    .max(10)
    .required(),
  language: Joi.string().optional(),
}).required();

export function validateOcrRequest(req, res, next) {
  const { error, value } = ocrRequestSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    return res.status(400).json({
      error: 'Validation error',
      details: error.details.map((d) => d.message),
    });
  }

  // eslint-disable-next-line no-param-reassign
  req.body = value;
  return next();
}

export function validateBatchOcrRequest(req, res, next) {
  const { error, value } = batchOcrRequestSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    return res.status(400).json({
      error: 'Validation error',
      details: error.details.map((d) => d.message),
    });
  }

  // eslint-disable-next-line no-param-reassign
  req.body = value;
  return next();
}


