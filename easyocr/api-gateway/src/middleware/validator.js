import Joi from 'joi';

const ocrRequestSchema = Joi.object({
  image_url: Joi.string().uri({ scheme: ['http', 'https'] }).required(),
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


