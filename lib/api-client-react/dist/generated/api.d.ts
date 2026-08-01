import type { QueryKey, UseMutationOptions, UseMutationResult, UseQueryOptions, UseQueryResult } from '@tanstack/react-query';
import type { ErrorResponse, HealthStatus, MiniAppDemoStatus, MiniAppProfile, MiniAppSubscription, SetMiniAppDemoModeRequest } from './api.schemas';
import { customFetch } from '../custom-fetch';
import type { ErrorType, BodyType } from '../custom-fetch';
type AwaitedInput<T> = PromiseLike<T> | T;
type Awaited<O> = O extends AwaitedInput<infer T> ? T : never;
type SecondParameter<T extends (...args: never) => unknown> = Parameters<T>[1];
export declare const getHealthCheckUrl: () => string;
/**
 * Returns server health status
 * @summary Health check
 */
export declare const healthCheck: (options?: RequestInit) => Promise<HealthStatus>;
export declare const getHealthCheckQueryKey: () => readonly ["/api/healthz"];
export declare const getHealthCheckQueryOptions: <TData = Awaited<ReturnType<typeof healthCheck>>, TError = ErrorType<unknown>>(options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof healthCheck>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}) => UseQueryOptions<Awaited<ReturnType<typeof healthCheck>>, TError, TData> & {
    queryKey: QueryKey;
};
export type HealthCheckQueryResult = NonNullable<Awaited<ReturnType<typeof healthCheck>>>;
export type HealthCheckQueryError = ErrorType<unknown>;
/**
 * @summary Health check
 */
export declare function useHealthCheck<TData = Awaited<ReturnType<typeof healthCheck>>, TError = ErrorType<unknown>>(options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof healthCheck>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}): UseQueryResult<TData, TError> & {
    queryKey: QueryKey;
};
export declare const getGetMiniAppProfileUrl: () => string;
/**
 * Requires a valid Telegram WebApp initData string in the X-Telegram-Init-Data header
 * @summary Get the current Telegram Mini App user's profile, subscription, and boxes
 */
export declare const getMiniAppProfile: (options?: RequestInit) => Promise<MiniAppProfile>;
export declare const getGetMiniAppProfileQueryKey: () => readonly ["/api/miniapp/me"];
export declare const getGetMiniAppProfileQueryOptions: <TData = Awaited<ReturnType<typeof getMiniAppProfile>>, TError = ErrorType<ErrorResponse>>(options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getMiniAppProfile>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}) => UseQueryOptions<Awaited<ReturnType<typeof getMiniAppProfile>>, TError, TData> & {
    queryKey: QueryKey;
};
export type GetMiniAppProfileQueryResult = NonNullable<Awaited<ReturnType<typeof getMiniAppProfile>>>;
export type GetMiniAppProfileQueryError = ErrorType<ErrorResponse>;
/**
 * @summary Get the current Telegram Mini App user's profile, subscription, and boxes
 */
export declare function useGetMiniAppProfile<TData = Awaited<ReturnType<typeof getMiniAppProfile>>, TError = ErrorType<ErrorResponse>>(options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getMiniAppProfile>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}): UseQueryResult<TData, TError> & {
    queryKey: QueryKey;
};
export declare const getSetMiniAppDemoModeUrl: () => string;
/**
 * Requires a valid Telegram WebApp initData string in the X-Telegram-Init-Data header
 * @summary Flip the current user's trading mode between demo (virtual balance) and live (real exchange)
 */
export declare const setMiniAppDemoMode: (setMiniAppDemoModeRequest: SetMiniAppDemoModeRequest, options?: RequestInit) => Promise<MiniAppDemoStatus>;
export declare const getSetMiniAppDemoModeMutationOptions: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof setMiniAppDemoMode>>, TError, {
        data: BodyType<SetMiniAppDemoModeRequest>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationOptions<Awaited<ReturnType<typeof setMiniAppDemoMode>>, TError, {
    data: BodyType<SetMiniAppDemoModeRequest>;
}, TContext>;
export type SetMiniAppDemoModeMutationResult = NonNullable<Awaited<ReturnType<typeof setMiniAppDemoMode>>>;
export type SetMiniAppDemoModeMutationBody = BodyType<SetMiniAppDemoModeRequest>;
export type SetMiniAppDemoModeMutationError = ErrorType<ErrorResponse>;
/**
* @summary Flip the current user's trading mode between demo (virtual balance) and live (real exchange)
*/
export declare const useSetMiniAppDemoMode: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof setMiniAppDemoMode>>, TError, {
        data: BodyType<SetMiniAppDemoModeRequest>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationResult<Awaited<ReturnType<typeof setMiniAppDemoMode>>, TError, {
    data: BodyType<SetMiniAppDemoModeRequest>;
}, TContext>;
export declare const getCheckMiniAppSubscriptionUrl: () => string;
/**
 * Requires a valid Telegram WebApp initData string in the X-Telegram-Init-Data header
 * @summary Force a check of the TRON chain for a qualifying subscription payment
 */
export declare const checkMiniAppSubscription: (options?: RequestInit) => Promise<MiniAppSubscription>;
export declare const getCheckMiniAppSubscriptionMutationOptions: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof checkMiniAppSubscription>>, TError, void, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationOptions<Awaited<ReturnType<typeof checkMiniAppSubscription>>, TError, void, TContext>;
export type CheckMiniAppSubscriptionMutationResult = NonNullable<Awaited<ReturnType<typeof checkMiniAppSubscription>>>;
export type CheckMiniAppSubscriptionMutationError = ErrorType<ErrorResponse>;
/**
* @summary Force a check of the TRON chain for a qualifying subscription payment
*/
export declare const useCheckMiniAppSubscription: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof checkMiniAppSubscription>>, TError, void, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationResult<Awaited<ReturnType<typeof checkMiniAppSubscription>>, TError, void, TContext>;
export {};
//# sourceMappingURL=api.d.ts.map