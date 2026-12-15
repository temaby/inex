using inex.Data.Models;
using inex.Data.Repositories.Base;
using inex.Services.Exceptions;

namespace inex.Services.Services.Authorization;

public sealed class LinkedAccountReadScopeResolver : ILinkedAccountReadScopeResolver
{
    private readonly IInExUnitOfWork _unitOfWork;

    public LinkedAccountReadScopeResolver(IInExUnitOfWork unitOfWork)
    {
        _unitOfWork = unitOfWork;
    }

    public int Resolve(int authenticatedUserId, int? linkedUserId)
    {
        if (!linkedUserId.HasValue)
        {
            return authenticatedUserId;
        }

        bool canRead = ActiveLinks(_unitOfWork, authenticatedUserId)
            .Any(link => link.LinkedUserId == linkedUserId.Value);

        if (!canRead)
        {
            throw new ResourceNotFoundException("Requested linked user is unavailable.");
        }

        return linkedUserId.Value;
    }

    internal static IQueryable<UserAccountLink> ActiveLinks(IInExUnitOfWork unitOfWork, int masterUserId) =>
        unitOfWork.UserAccountLinkRepository.Get(true,
            link => link.MasterUserId == masterUserId && link.Status == UserAccountLinkStatus.Active);
}
