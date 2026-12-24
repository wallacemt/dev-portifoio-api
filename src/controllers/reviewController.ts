import { type Request, type Response, Router } from 'express';
import AuthPolice from '../middleware/authPolice';
import { ReviewService } from '../services/reviewService';
import { clientIp } from '../utils/clientIp';
import errorFilter from '../utils/isCustomError';

export class ReviewController {
  routerPublic = Router();
  routerPrivate = Router();
  private reviewService = new ReviewService();

  constructor() {
    this.routerPublic.get('/owner/:ownerId', this.findPublic.bind(this));
    this.routerPublic.post('/', this.create.bind(this));

    this.routerPrivate.use(AuthPolice);
    this.routerPrivate.get('/', this.findAll.bind(this));
    this.routerPrivate.put('/:id/status', this.updateStatus.bind(this));
    this.routerPrivate.delete('/:id/delete', this.delete.bind(this));
  }

  async findPublic(req: Request, res: Response) {
    try {
      res
        .status(200)
        .json(
          await this.reviewService.findPublic(
            req.params.ownerId || '',
            req.query
          )
        );
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async create(req: Request, res: Response) {
    try {
      await this.reviewService.create(req.body, clientIp(req));
      res.status(201).json({ received: true });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async findAll(req: Request, res: Response) {
    try {
      res.status(200).json(await this.reviewService.findAll(req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async updateStatus(req: Request, res: Response) {
    try {
      const review = await this.reviewService.updateStatus(
        req.params.id || '',
        req.userId,
        req.body
      );
      res
        .status(200)
        .json({ message: 'Avaliação atualizada com sucesso', review });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async delete(req: Request, res: Response) {
    try {
      await this.reviewService.delete(req.params.id || '', req.userId);
      res.status(200).json({ message: 'Avaliação excluída com sucesso' });
    } catch (error) {
      errorFilter(error, res);
    }
  }
}
