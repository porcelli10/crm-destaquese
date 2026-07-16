import AppError from "../../errors/AppError";
import QueueOption from "../../models/QueueOption";
import Queue from "../../models/Queue";

const ShowService = async (
  queueOptionId: number | string,
  companyId?: number
): Promise<QueueOption> => {
  const queue = await QueueOption.findOne({
    where: {
      id: queueOptionId
    },
    include: [
      {
        model: QueueOption,
        as: 'parent',
        where: { parentId: queueOptionId },
        required: false
      },
    ]
  });

  if (!queue) {
    throw new AppError("ERR_QUEUE_NOT_FOUND");
  }

  if (companyId !== undefined) {
    const parentQueue = await Queue.findByPk(queue.queueId);
    if (!parentQueue || Number(parentQueue.companyId) !== Number(companyId)) {
      throw new AppError("ERR_NO_PERMISSION", 403);
    }
  }

  return queue;
};

export default ShowService;
